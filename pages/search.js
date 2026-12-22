const container = document.getElementById('app');
const style = document.createElement('style');
style.textContent = CO.ui.CSS;
document.head.append(style);
container.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
document.body.dataset.theme = container.dataset.theme;
CO.ui.mount(container);
CO.createPanel({ full: true }).open('chats');
