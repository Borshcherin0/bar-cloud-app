let proposalTrigger;

function openProposal(date) {
    const form = document.getElementById('proposalForm');
    proposalTrigger = document.activeElement;
    if (date) form.elements.event_date.value = date;
    form.hidden = false;
    document.getElementById('proposalStatus').textContent = '';
    form.querySelector('h2').focus({preventScroll: true});
    form.scrollIntoView({behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start'});
}

function closeProposal() {
    document.getElementById('proposalForm').hidden = true;
    if (proposalTrigger?.isConnected) proposalTrigger.focus({preventScroll: true});
}

async function submitProposal(event) {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('[type="submit"]');
    const status = document.getElementById('proposalStatus');
    button.disabled = true;
    status.textContent = 'Отправляем…';
    try {
        const data = Object.fromEntries(new FormData(form));
        data.description = data.original_text;
        const response = await fetch(`${API_BASE}/api/event-proposals`, {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(data)
        });
        if (!response.ok) throw new Error('Не удалось отправить. Проверь поля и попробуй ещё раз.');
        form.reset();
        status.textContent = 'Предложение отправлено на модерацию!';
    } catch (error) {
        status.textContent = error.message;
    } finally {
        button.disabled = false;
    }
}

document.getElementById('proposalForm').addEventListener('keydown', event => {
    if (event.key === 'Escape') closeProposal();
});
