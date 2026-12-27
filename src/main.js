import gsap from 'gsap';
import content from './content.js';

const $ = s => document.querySelector(s), $$ = s => document.querySelectorAll(s);
const tel = 'tel:' + content.phone.replace(/[^+\d]/g, '');

$$('[data-name]').forEach(el => (el.textContent = content.name.join('\n')));
Object.assign($('[data-phone]'), { textContent: content.phone, href: tel });
$('.cards').append(...content.stats.map(([value, label]) => {
  const li = document.createElement('li'), b = document.createElement('b');
  b.textContent = value; li.append(b, label);
  return li;
}));
$('.cta').onclick = () => { location.href = tel; };
const burger = $('.burger'), menu = $('#menu');
const toggle = open => { menu.classList.toggle('open', open); burger.setAttribute('aria-expanded', open); };
burger.onclick = () => toggle(!menu.classList.contains('open'));
menu.onclick = e => e.target.closest('a') && toggle(false);
addEventListener('keydown', e => { if (e.key === 'Escape' && menu.classList.contains('open')) { toggle(false); burger.focus(); } });

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const shot = new URLSearchParams(location.search).get('t'); // ?t=4.4 — застывший кадр для scripts/shots.mjs

const ui = gsap.timeline({ paused: true, defaults: { ease: 'power3.out', duration: .8 } })
  .from('.cards li', { autoAlpha: 0, filter: 'blur(12px)', stagger: .12, duration: .7, clearProps: 'filter' }, 0)
  .from('.logo, .burger, nav, .concierge', { autoAlpha: 0, y: -40, clearProps: 'transform,translate,rotate,scale' }, 1)
  .from('.cta', { autoAlpha: 0, y: 60, clearProps: 'transform,translate,rotate,scale' }, 1)
  .from('h1, .lead, .note, .words, .credits', { autoAlpha: 0 }, 1);
document.documentElement.classList.remove('boot');
if (still) ui.progress(1); else if (shot !== null) ui.time(+shot); else ui.play();

const bar = $('#progress');
const progress = p => { bar.firstElementChild.style.transform = `scaleX(${p})`; bar.setAttribute('aria-valuenow', Math.round(p * 100)); if (p >= 1) bar.style.opacity = 0; };

try {
  const { start } = await import('./scene.js');
  await start({ canvas: $('#scene'), progress, still, shot: shot === null ? null : +shot, onSkip: () => ui.progress(1) });
} catch (e) {
  console.info('3D-сцена недоступна, показан статичный кадр:', e.message);
  $('#scene').hidden = true; $('#fallback').hidden = false; bar.hidden = true;
}
document.documentElement.dataset.ready = '1';
