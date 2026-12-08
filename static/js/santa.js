function santaBudget(value) {
    const budget = String(value ?? '').trim();
    return /^\d[\d \u00a0]*(?:[.,]\d+)?$/.test(budget) ? budget + ' ₽' : budget;
}

function santaCode(id) {
    try { return localStorage.getItem('monster-santa-' + id) || ''; }
    catch { return ''; }
}

async function santaRequest(path = '', method = 'GET', body, token) {
    const response = await fetch('/api/santa' + path, {
        method, cache: 'no-store',
        headers: {'Content-Type': 'application/json', ...(token ? {Authorization: 'Bearer ' + token} : {})},
        ...(body ? {body: JSON.stringify(body)} : {})
    });
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Проверь поля и попробуй снова');
    return data;
}

async function loadSanta() {
    const container = document.getElementById('santaGames');
    container.textContent = 'Загружаем игры…';
    try {
        const games = await santaRequest();
        container.innerHTML = games.length ? games.map(game => `
            <section class="santa-card" data-santa-id="${game.id}">
                <div class="santa-heading"><span class="santa-gift" aria-hidden="true">🎁</span>
                    <div><h3>${esc(game.title)}</h3><p>Бюджет подарка: ${esc(santaBudget(game.budget))}</p></div></div>
                <p class="santa-meta">${game.participants} участников · ${game.status === 'open' ? 'Регистрация открыта' : 'Жеребьёвка проведена'}</p>
                <div class="santa-account"></div>
                <p class="santa-status" role="status"></p>
            </section>`).join('') : '<p class="menu-loading">Игра скоро появится. Следи за объявлениями бара!</p>';
        for (const game of games) {
            const card = container.querySelector(`[data-santa-id="${game.id}"]`);
            renderSantaEntry(card, game);
            const token = santaCode(game.id);
            if (token) await restoreSanta(card, game.id, token);
        }
    } catch (error) { container.textContent = error.message; }
}

function renderSantaEntry(card, game) {
    card.querySelector('.santa-account').innerHTML = `
        ${game.status === 'open' ? `<form class="santa-form" onsubmit="joinSanta(event, '${game.id}')">
            <label>Имя или ник<input name="name" required maxlength="100" autocomplete="nickname"></label>
            <label>Что тебя порадует?<textarea name="wish" rows="3" maxlength="2000" placeholder="Пожелания, интересы, что лучше не дарить"></textarea></label>
            <button class="proposal-button proposal-button-primary" type="submit">Участвовать</button>
        </form>` : ''}
        <details class="santa-restore"><summary>Уже участвую · войти по коду</summary>
            <form class="santa-form" onsubmit="loginSanta(event, '${game.id}')">
                <label>Личный код<input name="code" required autocomplete="off" spellcheck="false"></label>
                <button class="proposal-button" type="submit">Открыть моё участие</button>
            </form>
        </details>`;
}

async function restoreSanta(card, id, token) {
    try {
        const player = await santaRequest('/' + id + '/me', 'GET', null, token);
        // Preserve the code in the active card even when browser storage is unavailable.
        card.santaToken = token;
        try { localStorage.setItem('monster-santa-' + id, token); } catch {}
        card.querySelector('.santa-account').innerHTML = `
            <h4>Ты в игре, ${esc(player.name)}!</h4>
            ${player.recipient_name ? `<div class="santa-reveal">
                <button class="proposal-button proposal-button-primary" type="button" onclick="this.nextElementSibling.hidden=false;this.hidden=true">Узнать, кому дарить</button>
                <div hidden><p class="santa-meta">Ты готовишь подарок для</p><h3>${esc(player.recipient_name)}</h3>
                    <p class="santa-wish">${esc(player.recipient_wish || 'Пусть это будет сюрприз!')}</p></div>
            </div>` : `<p class="santa-meta">После жеребьёвки здесь появится твой получатель.</p>
                <form class="santa-form" onsubmit="saveSantaWish(event, '${id}')">
                    <label>Мои пожелания<textarea name="wish" maxlength="2000" rows="3">${esc(player.wish)}</textarea></label>
                    <input type="hidden" name="name" value="${esc(player.name)}">
                    <button class="proposal-button" type="submit">Сохранить пожелания</button>
                </form>`}
            <details class="santa-restore"><summary>Мой личный код</summary>
                <p class="santa-meta">Сохрани его для входа с другого устройства. Код открывает твоего получателя — держи его в секрете.</p>
                <input class="santa-code" readonly aria-label="Личный код участника" value="${esc(token)}" onclick="this.select()">
            </details>
            <div class="proposal-actions"><button class="proposal-button proposal-button-quiet" type="button" onclick="loadSanta()">Обновить</button>
            <button class="proposal-button proposal-button-quiet" type="button" onclick="logoutSanta('${id}')">Выйти на этом устройстве</button></div>`;
        return true;
    } catch (error) {
        card.querySelector('.santa-status').textContent = error.message;
        return false;
    }
}

async function joinSanta(event, id) {
    event.preventDefault();
    const form = event.target, card = form.closest('.santa-card');
    const button = form.querySelector('button');
    button.disabled = true;
    try {
        const result = await santaRequest('/' + id + '/join', 'POST', Object.fromEntries(new FormData(form)));
        // Show the recovery code before any further network request.
        card.santaToken = result.token;
        try { localStorage.setItem('monster-santa-' + id, result.token); } catch {}
        card.querySelector('.santa-status').textContent = 'Сохрани личный код: ' + result.token;
        const restored = await restoreSanta(card, id, result.token);
        card.querySelector('.santa-status').textContent = restored
            ? 'Ты участвуешь! Сохрани код в разделе «Мой личный код».'
            : 'Ты участвуешь. Сохрани личный код для входа: ' + result.token;
    } catch (error) { card.querySelector('.santa-status').textContent = error.message; }
    finally { button.disabled = false; }
}

async function loginSanta(event, id) {
    event.preventDefault();
    const form = event.target, button = form.querySelector('button');
    button.disabled = true;
    await restoreSanta(form.closest('.santa-card'), id, form.elements.code.value.trim());
    button.disabled = false;
}

async function saveSantaWish(event, id) {
    event.preventDefault();
    const form = event.target, card = form.closest('.santa-card'), button = form.querySelector('button');
    button.disabled = true;
    try {
        await santaRequest('/' + id + '/me', 'PUT', Object.fromEntries(new FormData(form)), card.santaToken);
        card.querySelector('.santa-status').textContent = 'Пожелания сохранены';
    } catch (error) { card.querySelector('.santa-status').textContent = error.message; }
    finally { button.disabled = false; }
}

async function loadSantaAdmin() {
    const container = document.getElementById('santaAdmin');
    try {
        const games = await santaRequest();
        container.innerHTML = games.map(g => `<div class="card"><h4>${esc(g.title)}</h4>
            <p>Бюджет подарка: ${esc(santaBudget(g.budget))} · Участников: ${g.participants}</p>
            ${g.status === 'open' ? `<button class="btn btn-accent" type="button" ${g.participants < 3 ? 'disabled' : ''} onclick="drawSanta('${g.id}', this)">Провести жеребьёвку</button><p>Нужно минимум 3 участника. После жеребьёвки регистрация закроется.</p>` : '<p>Жеребьёвка проведена</p>'}</div>`).join('') || '<p>Игр пока нет</p>';
    } catch (error) { container.textContent = error.message; }
}

async function createSanta(event) {
    event.preventDefault();
    const form = event.target, button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
        await santaRequest('', 'POST', Object.fromEntries(new FormData(form)));
        form.reset();
        await loadSantaAdmin();
        showToast('Игра открыта для гостей');
    } catch (error) { showToast(error.message, 'err'); }
    finally { button.disabled = false; }
}

async function drawSanta(id, button) {
    if (!confirm('Провести жеребьёвку? Регистрация и редактирование пожеланий закроются.')) return;
    button.disabled = true;
    try {
        await santaRequest('/' + id + '/draw', 'POST');
        await loadSantaAdmin();
        showToast('Получатели распределены');
    } catch (error) { showToast(error.message, 'err'); button.disabled = false; }
}

function logoutSanta(id) {
    try { localStorage.removeItem('monster-santa-' + id); } catch {}
    loadSanta();
}
