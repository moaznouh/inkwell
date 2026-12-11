import './style.css';
import { initHero } from './hero';
import { initStory } from './story';
import { audio } from './audio';

const nav = document.getElementById('nav')!;
const onScroll = () => nav.classList.toggle('stuck', scrollY > 40);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

// sound: off until the visitor flips the switch
const sBtn = document.getElementById('soundBtn')!, sLbl = document.getElementById('soundLabel')!;
const paintSound = () => { sBtn.setAttribute('aria-checked', String(audio.on)); sLbl.textContent = audio.on ? 'Sound on' : 'Sound off'; };
sBtn.addEventListener('click', async () => { await audio.set(!audio.on); paintSound(); if (audio.on) audio.plink('a', 0.9); });
paintSound();
// a saved "on" is honored only after the first real gesture (browsers keep audio locked until then)
if (audio.remembered) {
  const once = (e: Event) => {
    removeEventListener('pointerdown', once, true); removeEventListener('keydown', once, true);
    if ((e.target as HTMLElement | null)?.closest?.('#soundBtn')) return;
    audio.set(true).then(paintSound);
  };
  addEventListener('pointerdown', once, true); addEventListener('keydown', once, true);
}

const hero = await initHero();
(window as any).__hero = hero;
initStory(hero);
