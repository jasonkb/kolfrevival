// Launch a native (arm64) Chromium even though node runs under Rosetta.
import { chromium } from 'playwright-core';
import os from 'node:os';
import fs from 'node:fs';
const CFT = os.homedir() + '/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
export async function launch(opts = {}) {
	if (fs.existsSync(CFT)) return chromium.launch({ executablePath: CFT, headless: true, ...opts });
	return chromium.launch({ channel: 'chrome', headless: true, ...opts });
}
