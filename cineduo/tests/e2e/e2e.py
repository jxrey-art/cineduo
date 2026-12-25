import json, os, re, subprocess, time, sys, urllib.request
from playwright.sync_api import sync_playwright

APP = 'http://localhost:3000'
UMD = open('node_modules/@supabase/supabase-js/dist/umd/supabase.js', 'rb').read()
MOCK = open('youtube-mock.js', 'rb').read()
results, errors = [], []

def check(name, ok, detail=''):
    results.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail else ''), flush=True)

def sql(q):
    return subprocess.run(['psql', '-h', '/tmp', '-p', '54329', '-U', 'postgres', '-d', 'cineduo', '-tAc', q], capture_output=True, text=True).stdout.strip()

def user(browser, lang='fr', mock=None, **kw):
    ctx = browser.new_context(locale=lang, **kw)
    ctx.add_init_script(f"if(location.protocol!=='about:')if(!localStorage.getItem('cineduo.lang'))localStorage.setItem('cineduo.lang','{lang}');if(location.protocol!=='about:')localStorage.setItem('mock',{json.dumps(json.dumps(mock or {}))})")
    ctx.route(re.compile(r'https://cdn\.jsdelivr\.net/.*'), lambda r: r.fulfill(body=UMD, content_type='text/javascript'))
    ctx.route('https://www.youtube.com/iframe_api', lambda r: r.fulfill(body=MOCK, content_type='text/javascript'))
    ctx.route(re.compile(r'https://i\.ytimg\.com/.*'), lambda r: r.fulfill(status=404))
    ctx.route(re.compile(r'.*/api/video\?.*'), lambda r: r.fulfill(json={'ok': False, 'reason': 'not_embeddable'} if 'BLOCKED0000' in r.request.url else {'ok': True, 'title': 'Vidéo de test'}))
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    return page

def wait(page, js, timeout=8000):
    try:
        page.wait_for_function(js, timeout=timeout); return True
    except Exception:
        return False

def create(page, nick, visibility, name):
    page.goto(APP + '/#/create')
    page.fill('input[name=url]', 'https://youtu.be/dQw4w9WgXcQ')
    page.fill('input[name=nickname]', nick)
    page.fill('input[name=name]', name)
    page.check(f'input[value={visibility}]')
    page.click('form button[type=submit]')
    page.wait_for_selector('.room .invite-link')
    wait(page, "window.__yt && !document.querySelector('.ctl.play').disabled")
    return page.input_value('.invite-link')

def join(page, link, nick):
    page.goto(link)
    page.fill('input[name=nickname]', nick)
    page.click('form button[type=submit]')
    page.wait_for_selector('.room')
    wait(page, "window.__yt && !document.querySelector('.ctl.play').disabled")

def seq(code): return int(sql(f"select playback_seq from rooms where room_code='{code}'"))
def st(p): return p.evaluate('[window.__yt.state, window.__yt.getCurrentTime()]')
def all_state(pages, s): return all(wait(p, f'window.__yt.state==={s}') for p in pages)
def close_times(pages, tol=1.6):
    t = [st(p)[1] for p in pages]; return max(t) - min(t) <= tol, [round(x, 2) for x in t]

with sync_playwright() as pw:
    b = pw.chromium.launch()
    a, bob, carl = user(b, 'fr'), user(b, 'en'), user(b, 'es', mock={'latency': 900})

    a.goto(APP); a.fill('#invite', 'n importe quoi'); a.click('.joinbar button')
    check('Accueil : lien invalide refusé', wait(a, "document.querySelector('#toast').classList.contains('show')"))
    a.goto(APP + '/#/create'); a.fill('input[name=url]', 'https://vimeo.com/1'); a.fill('input[name=nickname]', 'Alice'); a.click('form button[type=submit]')
    check('Lien non YouTube refusé', 'non reconnu' in a.inner_text('.error'))
    a.fill('input[name=url]', 'https://youtu.be/BLOCKED0000'); a.click('form button[type=submit]')
    check('Vidéo non intégrable refusée', wait(a, "document.querySelector('.error').textContent.includes('intégrée')"))

    link = create(a, 'Alice', 'public', 'Soirée ciné'); code = link.split('/')[-1]
    check('1. Créer un salon public', re.fullmatch(r'[a-f0-9]{32}', code))
    priv = create(user(b), 'Pia', 'private', 'Secret'); pcode = priv.split('/')[-1]
    check('2. Créer un salon privé', sql(f"select visibility from rooms where room_code='{pcode}'") == 'private')

    bob.goto(APP); bob.fill('#invite', link); bob.click('.joinbar button')
    bob.fill('input[name=nickname]', 'alice'); bob.click('form button[type=submit]')
    check('Pseudo déjà pris refusé', wait(bob, "document.querySelector('.error')?.textContent.includes('taken')"))
    bob.fill('input[name=nickname]', 'Bob'); bob.click('form button[type=submit]'); bob.wait_for_selector('.room')
    check('3. Rejoindre par lien d’invitation', wait(a, "document.querySelectorAll('.members li').length===2"))
    join(carl, link, 'Carl')
    wait(bob, "window.__yt && !document.querySelector('.ctl.play').disabled")
    pages = [a, bob, carl]
    check('5. Même salon dans 3 sessions', all(wait(p, "document.querySelectorAll('.members li').length===3") for p in pages))
    check('Aucune commande parasite à l’arrivée', seq(code) == 0, f'seq={seq(code)}')

    a.click('.ctl.play')
    check('Lecture depuis Alice : tout le monde lit', all_state(pages, 1))
    time.sleep(3); ok, t = close_times(pages); check('Synchronisation en lecture (≤1,6 s, dont 1 réseau lent)', ok, t)
    check('Pas de boucle après lecture', seq(code) == 1, f'seq={seq(code)}')

    bob.click('.ctl.play')
    check('6. Pause depuis Bob : tout le monde en pause', all_state(pages, 2))
    time.sleep(1); ok, t = close_times(pages, 1.0); check('Même position en pause', ok, t)
    check('Pas de boucle après pause', seq(code) == 2, f'seq={seq(code)}')

    carl.click('.ctl.play')
    check('7. Reprise depuis Carl', all_state(pages, 1))

    bob.eval_on_selector('.seek', "s=>{s.value=300;s.dispatchEvent(new Event('change'))}")
    check('8a. Saut en avant à 5:00', all(wait(p, 'Math.abs(window.__yt.getCurrentTime()-301)<4 && window.__yt.state===1') for p in pages))
    time.sleep(1.5); a.click('.ctl.back'); time.sleep(2)
    ok, t = close_times(pages); check('8b. Saut en arrière (−10 s)', ok and max(t) < 300, t)
    before = seq(code); time.sleep(5)
    check('Stabilité : aucune commande spontanée pendant 5 s', seq(code) == before, f'{before}->{seq(code)}')

    time.sleep(1.2); carl.evaluate('window.__yt.userPause()')
    check('Pause faite dans la vidéo elle-même : propagée', all_state(pages, 2))
    time.sleep(1.2); a.evaluate('window.__yt.userPlay()')
    check('Lecture faite dans la vidéo elle-même : propagée', all_state(pages, 1))
    ok = 0
    for i in range(8):
        time.sleep(1.05 + i * 0.13)
        playing = i % 2 == 1
        pages[i % 3].evaluate('window.__yt.userPlay()' if playing else 'window.__yt.userPause()')
        ok += all(wait(p, f'window.__yt.state==={1 if playing else 2}', 4000) for p in pages)
    check('Actions natives répétées à différents instants', ok == 8, f'{ok}/8')
    time.sleep(2); before = seq(code); log = len(bob.evaluate('window.__yt.log'))
    bob.evaluate('window.__yt.stall(5000)'); time.sleep(4)
    check('Mise en mémoire tampon : ni pause globale ni forçage', seq(code) == before and len(bob.evaluate('window.__yt.log')) == log)
    time.sleep(5); ok, t = close_times(pages); check('Rattrapage après la mise en mémoire tampon', ok, t)

    dan = user(b, mock={'latency': 600}); join(dan, link, 'Dan')
    check('9. Arrivée pendant la lecture : bonne position', wait(dan, f'window.__yt.state===1 && Math.abs(window.__yt.getCurrentTime()-{st(a)[1]})<8'))
    time.sleep(3); ok, t = close_times([a, dan]); check('9b. Nouvel arrivant synchronisé', ok, t)

    eve = user(b, mock={'blockAutoplay': True}); before = seq(code); join(eve, link, 'Eve')
    check('Autoplay bloqué : bouton « Rejoindre la lecture »', wait(eve, "!document.querySelector('.blocked').hidden", 10000))
    eve.evaluate('window.__yt.blockAutoplay=false'); eve.click('.blocked button')
    check('…un clic suffit, sans commande envoyée au salon', wait(eve, 'window.__yt.state===1') and seq(code) == before)
    dan.click('text=Quitter'); eve.click('text=Quitter')
    check('Départs visibles dans la liste', wait(a, "document.querySelectorAll('.members li').length===3"))

    # simultaneous commands
    before = seq(code)
    a.evaluate("document.querySelector('.ctl.play').click()"); bob.evaluate("document.querySelector('.ctl.play').click()")
    time.sleep(3)
    states = [st(p)[0] for p in pages]; status = sql(f"select playback_status from rooms where room_code='{code}'")
    check('Commandes simultanées : état unique et cohérent', len(set(states)) == 1 and states[0] == (1 if status == 'playing' else 2), f'{states} {status}')

    # reconnect
    if status == 'paused': a.click('.ctl.play'); all_state(pages, 1)
    uid = json.loads(bob.evaluate("localStorage.getItem('cineduo.auth')"))['user']['id']
    bob.context.set_offline(True); urllib.request.urlopen(f'http://localhost:54321/admin/drop?uid={uid}')
    time.sleep(1); a.click('.ctl.play'); wait(carl, 'window.__yt.state===2')
    check('10a. Coupure : statut hors ligne affiché', wait(bob, "document.querySelector('.status').classList.contains('offline')", 12000))
    time.sleep(2); bob.context.set_offline(False)
    check('10b. Reconnexion : resynchronisé sur l’état du salon', wait(bob, 'window.__yt.state===2', 20000) and wait(bob, "document.querySelector('.status').classList.contains('connected')", 20000))
    ok, t = close_times(pages, 1.2); check('10c. Même position après reconnexion', ok, t)
    bob.reload(); bob.wait_for_selector('.room')
    check('Rechargement : identité conservée, sans redemander le pseudo', wait(bob, "[...document.querySelectorAll('.members li')].some(li=>li.textContent.startsWith('Bob'))"))
    check('Toujours un seul « Bob » en base', sql(f"select count(*) from members m join rooms r on r.id=m.room_id where room_code='{code}' and nickname='Bob'") == '1')

    # chat
    xss = '<img src=x onerror="window.pwned=1">'
    a.fill('.composer input', 'Salut à tous'); a.press('.composer input', 'Enter')
    check('11. Message reçu sans recharger', all(wait(p, "document.querySelector('.messages').textContent.includes('Salut à tous')") for p in pages))
    check('Pseudo et heure affichés', a.inner_text('.message strong') == 'Alice' and re.search(r'\d\d:\d\d', bob.inner_text('.message time')))
    bob.fill('.composer input', xss); bob.press('.composer input', 'Enter')
    check('HTML affiché comme texte, jamais exécuté', wait(a, "document.querySelector('.messages').textContent.includes('onerror')") and a.evaluate("!window.pwned && !document.querySelector('.messages img')"))
    for i in range(9):
        carl.fill('.composer input', f'spam {i}'); carl.press('.composer input', 'Enter'); time.sleep(.25)
    check('Anti-spam : 6 messages max par 10 s', int(sql("select count(*) from messages where content like 'spam %'")) == 6)
    frank = user(b); join(frank, link, 'Frank')
    check('Historique chargé à l’arrivée', wait(frank, "document.querySelector('.messages').textContent.includes('Salut à tous')"))
    frank.click('text=Quitter')

    # privacy / security, called as an outsider with a real guest token
    out = user(b); out.goto(APP + '/#/explore')
    out.wait_for_selector('.room-card')
    listing = out.inner_text('.grid')
    check('4a. Salon privé absent de l’annuaire', 'Secret' not in listing and 'Soirée ciné' in listing)
    room_id = sql(f"select id from rooms where room_code='{code}'")
    probe = out.evaluate("""async (room) => {
      const { initSupabase, ensureSession, rpc } = await import('/js/supabase.js'); const c = await initSupabase(); await ensureSession();
      const res = {};
      for (const [k, f] of Object.entries({
        messages: () => rpc('get_messages', { p_room: room }), send: () => rpc('send_message', { p_room: room, p_content: 'x', p_client_id: crypto.randomUUID() }),
        control: () => rpc('control_playback', { p_room: room, p_action: 'play', p_position: null, p_event_id: crypto.randomUUID(), p_base_seq: 0 }),
        cleanup: () => rpc('cleanup_expired_rooms', {}), touch: () => rpc('cd_touch', { p_room: room }),
        fake: () => rpc('room_preview', { p_code: 'f'.repeat(32) }) })) { try { await f(); res[k] = 'ALLOWED'; } catch (e) { res[k] = e.message; } }
      res.channel = await new Promise((done) => c.channel('room:' + room, { config: { private: true } }).subscribe((s) => { if (s !== 'CLOSED') done(s); }));
      return res; }""", room_id)
    check('4b. Sans invitation valide : aucun accès', 'ROOM_NOT_FOUND' in probe['fake'], probe['fake'])
    check('12. Un étranger ne lit ni n’écrit rien', probe['messages'] == 'NOT_A_MEMBER' and probe['send'] == 'NOT_A_MEMBER' and probe['control'] == 'NOT_A_MEMBER', probe)
    check('12b. Canal temps réel refusé aux non-membres', probe['channel'] == 'CHANNEL_ERROR', probe['channel'])
    check('Fonctions internes non appelables', 'permission denied' in probe['cleanup'] and 'permission denied' in probe['touch'])
    denied = [subprocess.run(['psql','-h','/tmp','-p','54329','-U','postgres','-d','cineduo','-c',f'set role authenticated; select * from {t}'], capture_output=True, text=True).stderr for t in ['rooms','members','messages']]
    check('Tables illisibles directement', all('permission denied' in d for d in denied))
    other = create(user(b), 'Zed', 'public', 'Deuxième salon'); 
    check('13. L’annuaire se met à jour seul', wait(out, "document.querySelector('.grid').textContent.includes('Deuxième salon')", 9000))
    out.fill('input[type=search]', 'deuxi')
    check('Recherche dans l’annuaire', wait(out, "document.querySelectorAll('.room-card').length===1"))

    # mobile + desktop
    shots = '/tmp/cineduo-shots'; subprocess.run(['mkdir', '-p', shots])
    a.set_viewport_size({'width': 1366, 'height': 800}); a.screenshot(path=f'{shots}/desktop-room.png')
    m = user(b, viewport={'width': 375, 'height': 760}, is_mobile=True, has_touch=True)
    m.goto(APP); m.screenshot(path=f'{shots}/mobile-home.png')
    check('15a. Accueil mobile sans débordement', m.evaluate('document.documentElement.scrollWidth<=375'))
    join(m, link, 'Mobile'); time.sleep(1); m.screenshot(path=f'{shots}/mobile-room.png', full_page=True)
    boxes = m.evaluate("['.stage','.chat','.info'].map(s=>document.querySelector(s).getBoundingClientRect().top)")
    check('15b. Mobile : vidéo, puis discussion', boxes == sorted(boxes) and m.evaluate('document.documentElement.scrollWidth<=375'))
    d = a.evaluate("['.stage','.chat'].map(s=>document.querySelector(s).getBoundingClientRect().left)")
    check('15c. Bureau : vidéo à gauche, discussion à droite', d[0] < d[1] and a.evaluate('document.documentElement.scrollWidth<=1366'))
    a.select_option('#lang', 'es')
    check('Changement de langue sans quitter le salon', a.inner_text('.chat h2').strip() == 'Chat' and 'Miembros' in a.inner_text('.info'))
    a.goto(APP + '/#/'); a.screenshot(path=f'{shots}/desktop-home.png')

    if os.environ.get('FAST'):
        b.close()
        print(f"\n{sum(ok for _, ok in results)}/{len(results)} passed (FAST)"); sys.exit(not all(ok for _, ok in results))

    # 14. real timings, no database tampering
    for c in list(b.contexts): c.close()
    sql("delete from rooms")
    closer, crasher, back = user(b), user(b), user(b)
    l1 = create(closer, 'Clo', 'public', 'Fermeture'); l2 = create(crasher, 'Cra', 'public', 'Crash'); l3 = create(back, 'Ret', 'public', 'Retour')
    c1, c2, c3 = [l.split('/')[-1] for l in (l1, l2, l3)]
    exists = lambda c: sql(f"select count(*) from rooms where room_code='{c}'") == '1'
    closer.fill('.composer input', 'bientôt effacé'); closer.press('.composer input', 'Enter'); time.sleep(1)
    start = time.time()
    closer.close(run_before_unload=True); back.goto('about:blank')
    crasher.context.set_offline(True)
    uid = json.loads(crasher.evaluate("localStorage.getItem('cineduo.auth')"))['user']['id']
    urllib.request.urlopen(f'http://localhost:54321/admin/drop?uid={uid}')
    time.sleep(100); back.goto(l3); back.wait_for_selector('.room')
    check('14a. Retour pendant le délai : salon restauré', exists(c3))
    time.sleep(max(0, 135 - (time.time() - start))); check('14b. À 135 s : salon fermé proprement toujours présent', exists(c1))
    time.sleep(max(0, 162 - (time.time() - start))); check('14c. À 162 s : salon supprimé après fermeture', not exists(c1))
    check('14d. Messages supprimés avec le salon', sql("select count(*) from messages") == '0')
    check('14e. Coupure brutale : encore présent à 162 s (30 s de détection)', exists(c2))
    time.sleep(max(0, 192 - (time.time() - start))); check('14f. Coupure brutale : supprimé à 192 s', not exists(c2))
    check('14g. Salon avec membre revenu toujours vivant', exists(c3))
    late = user(b); late.goto(l1)
    check('14h. L’ancien lien est invalide', wait(late, "document.querySelector('h1')?.textContent.includes('n’existe plus')"))
    b.close()

check('Aucune erreur JavaScript', not errors, errors[:5])
print(f"\n{sum(ok for _, ok in results)}/{len(results)} réussis")
sys.exit(not all(ok for _, ok in results))
