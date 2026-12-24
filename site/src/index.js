import './style.css';
import { h } from './lib.js';

const gallery = document.querySelector('.gallery');
const demos = await (await fetch('demos/index.json')).json();
for (const d of demos) {
  gallery.append(
    h(
      'article',
      { className: 'card' },
      h('h2', {}, d.title),
      h('span', { className: d.status === 'ready' ? 'tag' : 'tag wip' }, d.status === 'ready' ? d.kind : 'data coming soon'),
      h('p', {}, d.description),
      h('a', { className: 'button', href: d.href ?? `demo.html?d=${d.id}` }, d.status === 'ready' ? 'Open demo' : 'Details'),
    ),
  );
}
