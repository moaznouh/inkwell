# Inkwell

Type a sentence and watch it bleed into water.

![Dark ink blooming through a glass tank of water](docs/blooming.jpg)

Every letter falls into the tank as a drop of ink. Drag to stir it. Tap the glass, and the ink gathers back into your sentence.

- Four inks: black, indigo, sepia and vermilion.
- Save a picture of it when you like how it looks.
- Six lines of old poetry that bleed and come back when you point at them.
- A small lab that shows the three rules behind the water: carry, spread and curl.

![The same tank with red ink](docs/vermilion.jpg)

## How it's made

Vite, TypeScript, GSAP and WebGL2. The water is a real fluid simulation running on the graphics card, with a separate layer for each ink. The sounds are made in the browser and are off until you turn them on. Nothing you type leaves your browser.

The cards section is a concept. Nothing is for sale.

## Run it

```
npm install
npm run dev     # http://127.0.0.1:5308
```

## Where the lines come from

- Emily Dickinson, *Poems*, 1891
- Matsuo Basho, 1686, in a plain English version written for this project
- William Blake, *Auguries of Innocence*, 1803
- William Shakespeare, *The Tempest*, 1611
- John Keats, *Endymion*, 1818

Fonts: Gambetta and Switzer, from Fontshare.
