/* The "Change theme" button. Each theme is a full page design (layout, type, shapes) written in designs.css.
   Loaded in <head> so a saved choice applies before the page paints. "Classic" uses the colours in config/firm.json; styles.css is the base all designs share.
   To add a design: add a line here and a [data-theme="id"] block in designs.css. thumb = small layout sketch: x, y, width, height, colour. */
(function () {
  'use strict';
  var KEY = 'tdsr-theme', root = document.documentElement;
  var DESIGNS = [
    { id: 'classic', name: 'Classic', note: 'Housing estate, bold result', bg: '#ffffff', thumb: [[0, 0, 44, 16, '#bfe8fa'], [22, 6, 6, 10, '#f2705c'], [29, 3, 5, 13, '#3d8fd1'], [35, 7, 6, 9, '#ffc93c'], [5, 13, 17, 16, '#fff'], [5, 13, 17, 3, '#d3dfe3'], [24, 13, 15, 16, 'brand']], font: 'Red+Hat+Display:wght@700;800;900&family=Red+Hat+Text:wght@400;500;600;700' },
    { id: 'magazine', name: 'Magazine', note: 'Large headline, one column', bg: '#fcfbf8', thumb: [[14, 3, 16, 2, '#1c1a17'], [6, 8, 32, 5, '#1c1a17'], [11, 16, 22, 5, '#8c1c13'], [11, 24, 22, 1, '#8b8577'], [11, 28, 22, 1, '#8b8577']], font: 'Newsreader:ital,wght@0,400;0,500;0,600;1,400' },
    { id: 'dashboard', name: 'Dashboard', note: 'Side menu and panels', bg: '#eef1f6', thumb: [[0, 0, 10, 32, '#182230'], [13, 4, 15, 7, '#fff'], [13, 13, 15, 7, '#fff'], [13, 22, 15, 7, '#fff'], [30, 4, 11, 25, '#fff'], [30, 4, 11, 8, '#1d57b0']], font: 'IBM+Plex+Sans:wght@400;600;700' },
    { id: 'night', name: 'Night', note: 'Dark split screen', bg: '#16191c', thumb: [[0, 0, 18, 32, '#0b0c0e'], [3, 8, 11, 3, '#f2eee6'], [3, 13, 8, 3, '#f2eee6'], [22, 5, 16, 5, '#e3c48d'], [22, 14, 18, 14, '#33393e']], font: 'Marcellus&family=Mulish:wght@400;600;700' },
    { id: 'pocket', name: 'Pocket', note: 'Phone-app style', bg: '#fff1ea', thumb: [[14, 3, 16, 3, '#fff'], [14, 8, 16, 6, '#bb3f0e'], [14, 16, 16, 13, '#fff']], font: 'Nunito:wght@400;600;700;800;900' }
  ];
  var FIRM_VARS = ['brand', 'accent', 'ink'], current = 'classic', firmColors = {};

  function find(id) { return DESIGNS.filter(function (d) { return d.id === id; })[0] || DESIGNS[0]; }
  function loadFont(d) {                    /* only the chosen design's fonts are fetched */
    if (!d.font || document.getElementById('font-' + d.id)) return;
    var l = document.createElement('link'); l.rel = 'stylesheet'; l.id = 'font-' + d.id;
    l.href = 'https://fonts.googleapis.com/css2?family=' + d.font + '&display=swap'; document.head.appendChild(l);
  }
  function apply(id) {
    var d = find(id); current = d.id; loadFont(d);
    root.setAttribute('data-theme', d.id);
    FIRM_VARS.forEach(function (k) { if (d.id === 'classic' && firmColors[k]) root.style.setProperty('--' + k, firmColors[k]); else root.style.removeProperty('--' + k); });
    [].forEach.call(document.querySelectorAll('.theme-opt'), function (b) { b.setAttribute('aria-pressed', b.dataset.design === current); });
  }
  function choose(id) { apply(id); try { localStorage.setItem(KEY, current); } catch (e) { /* storage blocked: the choice lasts until reload */ } }

  function sketch(d) {
    return '<svg class="theme-thumb" viewBox="0 0 44 32" aria-hidden="true"><rect width="44" height="32" fill="' + d.bg + '"/>' + d.thumb.map(function (r) {
      return '<rect x="' + r[0] + '" y="' + r[1] + '" width="' + r[2] + '" height="' + r[3] + '" rx="' + (d.id === 'pocket' ? 2 : 0) + '" style="fill:' + (r[4] === 'brand' ? 'var(--classic-brand, #0a5468)' : r[4]) + '"/>';
    }).join('') + '</svg>';
  }
  function build() {
    var box = document.getElementById('theme-picker'); if (!box) return;
    var btn = box.querySelector('button'), menu = document.createElement('div');
    menu.className = 'theme-menu'; menu.id = 'theme-menu'; menu.hidden = true;
    menu.setAttribute('role', 'group'); menu.setAttribute('aria-label', 'Page designs');
    DESIGNS.forEach(function (d) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'theme-opt'; b.dataset.design = d.id;
      b.innerHTML = sketch(d) + '<span><strong>' + d.name + '</strong><small>' + d.note + '</small></span>';
      b.onclick = function () { choose(d.id); toggle(false); window.scrollTo(0, 0); btn.focus({ preventScroll: true }); };
      menu.appendChild(b);
    });
    box.appendChild(menu);
    function toggle(open) { menu.hidden = !open; btn.setAttribute('aria-expanded', open); }
    btn.onclick = function () { toggle(menu.hidden); };
    document.addEventListener('click', function (e) { if (!box.contains(e.target)) toggle(false); });
    box.addEventListener('keydown', function (e) { if (e.key === 'Escape') { toggle(false); btn.focus(); } });
    apply(current);
  }

  try { current = find(localStorage.getItem(KEY)).id; } catch (e) { /* keep Classic */ }
  apply(current);
  document.addEventListener('DOMContentLoaded', build);
  window.TDSRTheme = { choose: choose, current: function () { return current; }, setFirmColors: function (c) {
    firmColors = c || {}; if (firmColors.brand) root.style.setProperty('--classic-brand', firmColors.brand); apply(current);
  } };
})();
