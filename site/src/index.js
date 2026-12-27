import './style.css';
import { h } from './lib.js';

const gallery = document.querySelector('.gallery');
const filter = /** @type {HTMLInputElement} */ (document.getElementById('filter'));
const demos = await (await fetch('demos/index.json')).json();
const cards = demos.map((d) => {
  const card = h(
    'article',
    { className: 'card' },
    h('h2', {}, h('a', { href: d.href ?? `demo.html?d=${d.id}` }, d.title)),
    h(
      'p',
      { className: 'tags' },
      h('span', { className: d.status === 'ready' ? 'tag' : 'tag wip' }, d.status === 'ready' ? d.kind : 'data coming soon'),
      d.library ? h('span', { className: 'tag lib', title: 'Map library used by this page' }, d.library) : '',
    ),
    h('p', {}, d.description),
  );
  gallery.append(card);
  return { card, text: `${d.title} ${d.kind} ${d.library} ${d.description}`.toLowerCase() };
});
filter.addEventListener('input', () => {
  const q = filter.value.trim().toLowerCase();
  for (const { card, text } of cards) card.hidden = !!q && !text.includes(q);
});
