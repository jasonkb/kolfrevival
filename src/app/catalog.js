// Where courses come from: the courses that shipped with KDE 3.5, the
// player's own courses (local library), and courses shared online.

import assets from './assets.gen.js';
import { KolfGame } from '../kolf/game.js';
import { listLocalCourses, getLocalCourse } from './storage.js';
import { getSharedCourseText, isOnline } from './online.js';

// The courses installed to $KDEDIR/share/apps/kolf/courses/
export const BUILTIN = ['Easy.kolf', 'Medium.kolf', 'Hard.kolf', 'Impossible', 'Classic.kolf', 'ReallyEasy', 'Practice', 'USApro'];
// shipped elsewhere in the package
export const EXTRA_BUILTIN = ['pool.kolf'];

const infoCache = new Map();
export function infoFor(ref, text) {
	if (infoCache.has(ref)) return infoCache.get(ref);
	const info = KolfGame.courseInfo(text);
	infoCache.set(ref, info);
	return info;
}
export function invalidateInfo(ref) { infoCache.delete(ref); }

// katz-brown.com: Kolf with Jason Katz-Brown's own course (personal/), first in the list
export const PERSONAL = typeof window !== 'undefined' && window.KOLF_PERSONAL && typeof window.KOLF_PERSONAL.course === 'string' ? window.KOLF_PERSONAL : null;
export const PERSONAL_REF = 'builtin:katz-brown.kolf';

export function builtinEntries() {
	const personal = PERSONAL ? [{ ref: PERSONAL_REF, kind: 'builtin', ...infoFor(PERSONAL_REF, PERSONAL.course) }] : [];
	return personal.concat([...BUILTIN, ...EXTRA_BUILTIN].map((f) => {
		const ref = 'builtin:' + f;
		const info = infoFor(ref, assets.courses[f]);
		return { ref, kind: 'builtin', ...info };
	}));
}

export function localEntries() {
	return listLocalCourses().map((c) => {
		const info = infoFor(c.id + '@' + c.updated, c.text);
		return { ref: c.id, kind: 'local', ...info, sharedCid: c.sharedCid || null, updated: c.updated };
	});
}

export async function courseText(ref) {
	if (!ref) return null;
	if (ref === PERSONAL_REF && PERSONAL) return PERSONAL.course;
	if (ref.startsWith('builtin:')) return assets.courses[ref.slice(8)] ?? null;
	if (ref.startsWith('local:')) return getLocalCourse(ref)?.text ?? null;
	if (ref.startsWith('shared:')) {
		if (!isOnline()) return null;
		const [uid, cid] = ref.slice(7).split('/');
		return await getSharedCourseText(uid, cid);
	}
	if (ref.startsWith('text:')) return ref.slice(5);
	return null;
}

export function isReadOnlyRef(ref) {
	return !ref || ref.startsWith('builtin:') || ref.startsWith('shared:');
}

export function scoreKeyFor(ref, info) {
	// KScoreDialog config group: "<untranslatedName> Highscores"
	if (ref && ref.startsWith('shared:')) return ref;
	if (ref && ref.startsWith('builtin:')) return 'builtin:' + info.untranslatedName;
	return 'course:' + info.untranslatedName;
}
