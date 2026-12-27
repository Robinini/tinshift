// Site frame for the example pages (not part of the examples' own code).
import 'ol/ol.css';
import 'leaflet/dist/leaflet.css';
import 'highlight.js/styles/github.css';
import './style.css';

for (const btn of document.querySelectorAll('button.copy')) {
  btn.addEventListener('click', async () => {
    const code = document.querySelector(`code[data-name="${btn.dataset.copy}"]`);
    await navigator.clipboard.writeText(code.textContent);
    btn.textContent = 'Copied';
    setTimeout(() => (btn.textContent = 'Copy'), 1500);
  });
}
