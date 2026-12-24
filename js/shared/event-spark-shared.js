// 이벤트 중인 버튼에 반짝이와 띠를 붙이거나(text) 뗀다(빈 값). 모양은 css/event-spark.css
function setEventSpark(button, text) {
    button.classList.toggle('event-spark', !!text);
    let badge = button.querySelector('.event-badge');
    if (!text) { if (badge) badge.remove(); return; }
    if (!badge) { badge = document.createElement('span'); badge.className = 'event-badge'; button.appendChild(badge); }
    badge.textContent = text;
}
