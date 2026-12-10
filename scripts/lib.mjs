import { chromium } from 'playwright-core';
import os from 'os';
export const EXE = `${os.homedir()}/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
export const URL = process.env.URL || 'http://127.0.0.1:5308/';
export const launch = () => chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
export const SEED = JSON.stringify([
  [1,25,1],[1,50,1],[0.9,25,1],[2,90,1],[2,25,0],[3,50,1],[3,25,1],[4,25,1],[5,90,1],[5,50,1],[6,25,1],[7,50,1],[7,25,1],[8,90,1],
].map(([d,m,done],i)=>({at:Date.now()-(9-d)*864e5,min:m,done:!!done})));
