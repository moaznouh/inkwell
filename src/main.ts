import './style.css';
import { initHero } from './hero';

const nav = document.getElementById('nav')!;
const onScroll = () => nav.classList.toggle('stuck', scrollY > 40);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

const hero = await initHero();
(window as any).__hero = hero;
