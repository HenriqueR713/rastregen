// Efeitos visuais: onda ao clicar e confete. Respeita "reduzir movimento" do sistema.
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function initFx() {
  document.addEventListener('pointerdown', (e) => {
    if (reduced()) return;
    const el = e.target.closest('.card, .btn, .tab, .nav');
    if (!el || el.disabled) return;
    const r = el.getBoundingClientRect(), size = Math.max(r.width, r.height) * 2;
    const s = document.createElement('span');
    s.className = 'ripple';
    s.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
    el.appendChild(s);
    setTimeout(() => s.remove(), 700);
  });
}

export function confetti() {
  if (reduced()) return;
  const box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
  const colors = ['#1a7dff', '#ff4d4f', '#ffc53d', '#36cfc9', '#9254de', '#52c41a'];
  for (let i = 0; i < 44; i++) {
    const p = document.createElement('i');
    p.style.cssText = `left:${Math.random() * 100}vw;background:${colors[i % colors.length]};--x:${(Math.random() - .5) * 200}px;--r:${Math.random() * 720}deg;--d:${1.6 + Math.random() * 1.4}s;animation-delay:${Math.random() * .4}s`;
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3600);
}