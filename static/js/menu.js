// ============ ГОСТЕВОЕ МЕНЮ ============
const API_BASE = window.location.origin;

const CATEGORIES = {
    'alco': { name: 'Коктейли', icon: '🍸' },
    'no_alco': { name: 'Напитки', icon: '🥤' },
    'hookah': { name: 'Кальяны', icon: '💨' },
    'poker': { name: 'Clown', icon: '♠️' },
}; 

// ============ ТАБЫ ============

const guestTabs = [...document.querySelectorAll('#categoriesNav [data-tab]')];
const guestTabKey = 'monster-bar-guest-tab';

function revealGuestTab(selected) {
    const navigation = document.getElementById('categoriesNav');
    const tabLeft = selected.getBoundingClientRect().left - navigation.getBoundingClientRect().left
        + navigation.scrollLeft - navigation.clientLeft;
    if (tabLeft < navigation.scrollLeft) {
        navigation.scrollLeft = tabLeft;
    } else if (tabLeft + selected.offsetWidth > navigation.scrollLeft + navigation.clientWidth) {
        navigation.scrollLeft = tabLeft + selected.offsetWidth - navigation.clientWidth;
    }
}

function showTab(tab, updateHash = true) {
    const selected = guestTabs.find(button => button.dataset.tab === tab) || guestTabs[0];
    const name = selected.dataset.tab;
    revealGuestTab(selected);
    if (updateHash && window.location.hash !== '#' + name) {
        window.history.pushState(null, '', '#' + name);
    }
    for (const button of guestTabs) {
        const active = button === selected;
        button.classList.toggle('active', active);
        if (active) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
        document.getElementById('tab-' + button.dataset.tab).classList.toggle('active', active);
    }
    try {
        sessionStorage.setItem(guestTabKey, name);
    } catch {
        // The menu still works when storage is blocked.
    }

    if (name === 'santa') loadSanta();
    if (name === 'events') loadEvents();
    if (name === 'leaderboards') loadLeaderboards();
    if (name === 'menu') loadMenu();
}

// ============ МЕНЮ ============

async function loadMenu() {
    try {
        const [drinksRes, inventoryRes] = await Promise.all([
            fetch(`${API_BASE}/api/drinks?menu_only=true`),
            fetch(`${API_BASE}/api/inventory/report?menu_only=true`).catch(() => null)
        ]);

        const drinks = await drinksRes.json();
        const inventory = inventoryRes ? await inventoryRes.json() : [];

        const stockMap = {};
        if (Array.isArray(inventory)) {
            inventory.forEach(item => { stockMap[item.drink_id] = item.max_servings; });
        }

        renderMenu(drinks, stockMap);
    } catch (e) {
        console.error('Ошибка загрузки меню:', e);
        document.getElementById('menuContainer').innerHTML =
            '<div class="menu-loading">Не удалось загрузить меню</div>';
    }
}

function guestDrinkName(drink) {
    return drink.category === 'poker' ? drink.name.replace(/покер[а-яё]*|poker/gi, 'Clown') : drink.name;
}

function guestDrinkPrice(drink) {
    return drink.price + (drink.category === 'poker' && /бай.?ин|buy.?in/i.test(drink.name) ? '' : ' ₽');
}

function renderMenu(drinks, stockMap) {
    const container = document.getElementById('menuContainer');

    if (!drinks.length) {
        container.innerHTML = '<div class="menu-loading">Меню пока пусто</div>';
        return;
    }

    const grouped = {};
    drinks.forEach(d => {
        if (d.price <= 0 || d.price_type !== 'regular') return;
        const cat = d.category || 'alco';
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(d);
    });

    const activeCategories = Object.entries(CATEGORIES).filter(([key]) => grouped[key]?.length);

    container.innerHTML = activeCategories.map(([key, cat]) => `
        <div class="category-section" id="cat-${key}">
            <div class="category-title">${cat.icon} ${cat.name}</div>
            <div class="drinks-grid">
                ${grouped[key].map(d => renderDrinkCard(d, stockMap)).join('')}
            </div>
        </div>
    `).join('');
}

function renderDrinkCard(d, stockMap) {
    var servings = stockMap[d.id];
    var outOfStock = servings !== undefined && servings === 0;

    var stockHtml = '';
    if (servings !== undefined) {
        if (servings >= 999) {
            stockHtml = '';
        } else if (servings > 5) {
            stockHtml = '<span class="drink-stock available">' + servings + ' порц.</span>';
        } else if (servings > 0) {
            stockHtml = '<span class="drink-stock low">' + servings + ' порц.</span>';
        } else {
            stockHtml = '<span class="drink-stock out">Нет</span>';
        }
    }

    var imageHtml = d.image_url
        ? '<img src="' + d.image_url + '" class="drink-image" alt="' + esc(guestDrinkName(d)) + '" loading="lazy">'
        : '<div class="drink-placeholder">🍹</div>';

    var ingredients = d.ingredients || [];

    return '<div class="drink-card ' + (outOfStock ? 'out-of-stock-card' : '') + '" onclick="showDrinkDetail(\'' + d.id + '\')">' +
        (outOfStock ? '<div class="out-of-stock-badge">WASTED</div>' : '') +
        '<div class="drink-image-container">' + imageHtml + '</div>' +
        '<div class="drink-info">' +
            '<div class="drink-name">' + esc(guestDrinkName(d)) + '</div>' +
            (ingredients.length ? '<div class="drink-tags">' + ingredients.slice(0, 3).map(function(i) { return '<span class="ingredient-tag">' + esc(i.name) + '</span>'; }).join('') + (ingredients.length > 3 ? '<span class="ingredient-tag">+' + (ingredients.length - 3) + '</span>' : '') + '</div>' : '') +
            '<div class="drink-footer">' +
                '<div class="drink-price">' + guestDrinkPrice(d) + '</div>' +
                stockHtml +
            '</div>' +
        '</div>' +
    '</div>';
}

// ============ СОБЫТИЯ ============
let currentMonth, currentYear;
let eventDates = {};

async function loadEvents() {
    try {
        const events = await fetch(`${API_BASE}/api/events`).then(r => r.json());

        eventDates = {};
        events.forEach(e => {
            if (!eventDates[e.event_date]) eventDates[e.event_date] = [];
            eventDates[e.event_date].push(e);
        });

        const now = new Date();
        currentMonth = now.getMonth();
        currentYear = now.getFullYear();

        renderCalendar();
        renderUpcomingEvents(events);
    } catch (e) {
        document.getElementById('eventsContainer').innerHTML =
            '<div class="menu-loading">Пока нет запланированных событий</div>';
    }
}

function renderCalendar() {
    const container = document.getElementById('eventsContainer');

    const proposalForm = document.getElementById('proposalForm');
    if (proposalForm) proposalForm.remove();
    container.innerHTML = `
        <div class="category-title">События</div>
        <div id="proposalFormHost"></div>
        <div class="events-layout">
            <div class="upcoming-events" id="upcomingEvents">
                <button type="button" class="proposal-invite" aria-controls="proposalForm" onclick="openProposal()">
                    <span class="proposal-invite-icon" aria-hidden="true">＋</span>
                    <span>Предложить событие</span>
                    <span class="proposal-invite-arrow" aria-hidden="true">↗</span>
                </button>
                <div class="category-subtitle">Ближайшие</div>
                <div id="upcomingList"></div>
            </div>
            <div class="calendar-card" id="calendarCard"></div>
        </div>
        <div class="all-events-section">
            <div class="category-subtitle">Остальные события</div>
            <div id="allEventsList" class="events-grid"></div>
        </div>
    `;

    if (proposalForm) document.getElementById('proposalFormHost').append(proposalForm);
    renderCalendarGrid();
}

function renderCalendarGrid() {
    const calContainer = document.getElementById('calendarCard');
    if (!calContainer) return;

    const months = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
                    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
    const daysOfWeek = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

    const firstDay = new Date(currentYear, currentMonth, 1);
    const lastDay = new Date(currentYear, currentMonth + 1, 0);
    const startDay = firstDay.getDay() || 7;
    const totalDays = lastDay.getDate();

    let calendarHTML = '';
    for (let i = 1; i < startDay; i++) {
        calendarHTML += '<div class="cal-day empty"></div>';
    }

    const today = new Date();
    for (let d = 1; d <= totalDays; d++) {
        const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const hasEvent = eventDates[dateStr];
        const isToday = d === today.getDate() && currentMonth === today.getMonth() && currentYear === today.getFullYear();

        calendarHTML += `
            <button type="button" class="cal-day ${hasEvent ? 'has-event' : 'cal-day-propose'} ${isToday ? 'today' : ''}"
                 aria-label="${hasEvent ? 'События' : 'Предложить событие'} на ${dateStr}"
                 onclick="${hasEvent ? 'showDayEvents' : 'openProposal'}('${dateStr}')">
                <span class="cal-num">${d}</span>
                ${hasEvent ? '<span class="cal-dot"></span>' : '<span class="cal-add" aria-hidden="true">+</span>'}
            </button>
        `;
    }

    calContainer.innerHTML = `
    <div class="cal-header">
        <button class="cal-nav" onclick="changeMonth(-1)">‹</button>
        <span class="cal-month-title">${months[currentMonth]} ${currentYear}</span>
        <button class="cal-nav" onclick="changeMonth(1)">›</button>
    </div>
    <div class="cal-weekdays">
        ${daysOfWeek.map(d => `<span>${d}</span>`).join('')}
    </div>
    <div class="cal-grid">${calendarHTML}</div>
    <div style="margin-top:12px;text-align:center;">
        <button class="cat-btn" onclick="syncCalendar()" style="font-size:12px;padding:8px 16px;">
            📅 Синхронизировать
        </button>
    </div>
`;
}

function changeMonth(delta) {
    currentMonth += delta;
    if (currentMonth > 11) { currentMonth = 0; currentYear++; }
    if (currentMonth < 0) { currentMonth = 11; currentYear--; }
    loadMonthEvents();
}

async function loadMonthEvents() {
    var monthStr = currentYear + '-' + String(currentMonth + 1).padStart(2, '0');
    try {
        var events = await fetch(API_BASE + '/api/events?month=' + monthStr).then(function(r) { return r.json(); });
        eventDates = {};
        events.forEach(function(e) {
            if (!eventDates[e.event_date]) eventDates[e.event_date] = [];
            eventDates[e.event_date].push(e);
        });
        renderCalendarGrid(); // только календарь
    } catch (e) {}
}

function showDayEvents(dateStr) {
    const events = eventDates[dateStr] || [];
    if (!events.length) return;

    const d = new Date(dateStr);
    const dateFormatted = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'long' });

    const html = `
        <div style="margin-bottom:16px;">
            <h4 style="font-family:'Tilt Neon',sans-serif;font-weight:400;">${dateFormatted}</h4>
        </div>
        ${events.map(e => `
            <div class="event-card-glass" style="margin-bottom:8px;cursor:pointer;" onclick="showEventDetail('${e.id}')">
                <div class="event-info">
                    <div class="event-title">${esc(e.title)}</div>
                    <div class="event-meta">${e.event_time?.slice(0,5)}</div>
                    ${e.description ? `<div class="event-desc">${esc(e.description)}</div>` : ''}
                </div>
            </div>
        `).join('')}
    `;

    showGuestModal('📅 События', html);
}

function renderUpcomingEvents(events) {
    const list = document.getElementById('upcomingList');
    if (!list) return;

    const upcoming = events
        .filter(e => new Date(e.event_date) >= new Date(new Date().setHours(0,0,0,0)))
        .sort((a, b) => new Date(a.event_date) - new Date(b.event_date))
        .slice(0, 4);

    if (!upcoming.length) {
        list.innerHTML = '<div class="menu-loading">Нет ближайших событий</div>';
        renderAllEvents(events, []);
        return;
    }

    list.innerHTML = upcoming.map(e => {
        const d = new Date(e.event_date);
        return `
            <div class="event-card-glass compact" onclick="showEventDetail('${e.id}')">
                <div class="event-date-badge">
                    <span class="event-day">${d.getDate()}</span>
                    <span class="event-month">${d.toLocaleDateString('ru-RU', {month: 'short'})}</span>
                </div>
                <div class="event-info">
                    <div class="event-title">${esc(e.title)}</div>
                    <div class="event-meta">${e.event_time?.slice(0,5)}</div>
                </div>
            </div>
        `;
    }).join('');

    renderAllEvents(events, upcoming);
}

function renderAllEvents(events, upcoming) {
    const list = document.getElementById('allEventsList');
    const section = document.querySelector('.all-events-section');
    if (!list || !section) return;

    const upcomingIds = new Set((upcoming || []).map(e => e.id));
    const remaining = events
        .filter(e => !upcomingIds.has(e.id))
        .sort((a, b) => new Date(a.event_date) - new Date(b.event_date));

    if (!remaining.length) {
        section.style.display = 'none';
        return;
    }

    section.style.display = 'block';

    list.innerHTML = remaining.map(e => {
        const d = new Date(e.event_date);
        const dateStr = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

        return `
            <div class="event-card-glass" onclick="showEventDetail('${e.id}')">
                <div class="event-date-badge">
                    <span class="event-day">${d.getDate()}</span>
                    <span class="event-month">${d.toLocaleDateString('ru-RU', {month: 'short'})}</span>
                </div>
                <div class="event-info">
                    <div class="event-title">${esc(e.title)}</div>
                    <div class="event-meta">${dateStr} • ${e.event_time?.slice(0,5)}</div>
                    ${e.description ? `<div class="event-desc">${esc(e.description)}</div>` : ''}
                </div>
            </div>
        `;
    }).join('');
}

function showEventDetail(eventId) {
    let event = null;
    for (const date in eventDates) {
        const found = eventDates[date].find(e => e.id === eventId);
        if (found) { event = found; break; }
    }

    if (!event) return;

    const d = new Date(event.event_date);
    const dateFormatted = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'long' });

    const html = `
        <div style="margin-bottom:20px;">
            <div style="font-family:'Tilt Neon',sans-serif;font-size:1.4em;font-weight:400;margin-bottom:8px;">${esc(event.title)}</div>
            <div class="event-date-badge" style="display:inline-flex;margin-bottom:12px;">
                <span class="event-day">${d.getDate()}</span>
                <span class="event-month">${d.toLocaleDateString('ru-RU', {month: 'short'})}</span>
            </div>
            <div style="font-size:0.9em;color:var(--text-secondary);margin-bottom:12px;">
                ${dateFormatted} • ${event.event_time?.slice(0,5)}
            </div>
            ${event.location ? `<div style="font-size:0.9em;color:var(--text-secondary);margin-bottom:12px;">📍 ${esc(event.location)}</div>` : ''}
            ${event.description ? `<div style="font-size:0.9em;color:var(--text);line-height:1.5;">${esc(event.description)}</div>` : ''}
        </div>
    `;

    showGuestModal('📅 Событие', html);
}

// ============ МОДАЛКА ============

function showGuestModal(title, content) {
    let modal = document.getElementById('guestModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'guestModal';
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content">
                <h3 id="guestModalTitle" style="color:var(--text);margin-bottom:16px;"></h3>
                <div id="guestModalBody"></div>
                <button class="btn-outline" onclick="closeGuestModal()" style="margin-top:12px;">Закрыть</button>
            </div>
        `;
        document.body.appendChild(modal);
        modal.addEventListener('click', function(e) {
            if (e.target === this) closeGuestModal();
        });
    }

    document.getElementById('guestModalTitle').textContent = title;
    document.getElementById('guestModalBody').innerHTML = content;
    modal.classList.add('active');
}

function closeGuestModal() {
    const modal = document.getElementById('guestModal');
    if (modal) modal.classList.remove('active');
}

function showDrinkDetail(drinkId) {
    // Ищем напиток в загруженных данных
    var drink = null;
    var allCards = document.querySelectorAll('.drink-card');
    // Делаем запрос к API чтобы получить полную информацию
    fetch(API_BASE + '/api/drinks?menu_only=true')
        .then(function(r) { return r.json(); })
        .then(function(drinks) {
            drink = drinks.find(function(d) { return d.id === drinkId; });
            if (!drink) return;
            
            var ingredients = drink.ingredients || [];
            var imageHtml = drink.image_url
                ? '<img src="' + drink.image_url + '" style="width:100%;border-radius:12px;margin-bottom:16px;" alt="' + esc(guestDrinkName(drink)) + '">'
                : '<div style="width:100%;height:160px;display:flex;align-items:center;justify-content:center;font-size:4em;background:linear-gradient(135deg,rgba(255,45,117,0.1),rgba(184,41,234,0.1));border-radius:12px;margin-bottom:16px;">🍹</div>';
            
            var html = imageHtml +
                '<div style="font-family:\'Tilt Neon\',sans-serif;font-size:1.6em;font-weight:400;margin-bottom:4px;">' + esc(guestDrinkName(drink)) + '</div>' +
                '<div style="font-size:1.4em;font-weight:700;color:var(--neon-gold);margin-bottom:16px;">' + guestDrinkPrice(drink) + '</div>';
            
            if (ingredients.length > 0) {
                html += '<div style="font-size:0.85em;color:var(--text-secondary);margin-bottom:8px;">Состав:</div>' +
                    '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:16px;">' +
                    ingredients.map(function(i) {
                        return '<span style="padding:6px 12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:20px;font-size:0.8em;">' + esc(i.name) + '</span>';
                    }).join('') +
                    '</div>';
            } else {
                html += '<div style="font-size:0.85em;color:var(--text-tertiary);margin-bottom:16px;">Состав не указан</div>';
            }
            
            showGuestModal('🍹 ' + esc(guestDrinkName(drink)), html);
        });
}



function syncCalendar() {
    var url = API_BASE + '/api/events/ical';
    var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    var isAndroid = /Android/.test(navigator.userAgent);
    
    if (isIOS) {
        // iOS — подписка
        window.location.href = url.replace('https://', 'webcal://');
    } else if (isAndroid) {
        // Android — скачиваем файл и предлагаем открыть
        var link = document.createElement('a');
        link.href = url;
        link.download = 'monster-bar-events.ics';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        
        showGuestModal('📅 Синхронизация',
            '<p>Файл календаря скачан ✅</p>' +
            '<p style="font-size:0.9em;color:var(--text-secondary);">Чтобы добавить события:</p>' +
            '<ol style="font-size:0.85em;color:var(--text-secondary);text-align:left;padding-left:16px;">' +
                '<li>Откройте <b>Google Календарь</b></li>' +
                '<li>Нажмите <b>+</b> → <b>Импорт</b></li>' +
                '<li>Выберите файл <b>monster-bar-events.ics</b></li>' +
            '</ol>'
        );
    } else {
        // Десктоп — просто качаем
        var link = document.createElement('a');
        link.href = url;
        link.download = 'monster-bar-events.ics';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }
}
// ============ УТИЛИТЫ ============

function esc(str) {
    const d = document.createElement('div');
    d.textContent = str || '';
    return d.innerHTML;
}

// ============ ЗАПУСК ============
let savedTab;
try {
    savedTab = sessionStorage.getItem(guestTabKey);
} catch {
    // Fall back to the drinks menu.
}
guestTabs.forEach(button => button.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    showTab(button.dataset.tab);
}));
window.addEventListener('hashchange', () => showTab(window.location.hash.slice(1), false));
const initialTab = window.location.hash ? window.location.hash.slice(1) : savedTab;
showTab(initialTab, false);
const activeGuestTab = document.querySelector('#categoriesNav .active').dataset.tab;
window.history.replaceState(null, '', '#' + activeGuestTab);

function revealActiveGuestTab() {
    revealGuestTab(document.querySelector('#categoriesNav .active'));
}
window.addEventListener('resize', revealActiveGuestTab);
if (document.fonts) document.fonts.ready.then(revealActiveGuestTab);
