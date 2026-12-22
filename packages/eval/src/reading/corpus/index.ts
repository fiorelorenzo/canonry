import type { ReadingWorld } from '../types.js';
import {
	brackwaterMireEnglish,
	brackwaterMireItalian,
	brackwaterMireMixed
} from './brackwater-mire.js';
import {
	thornwickCollegeEnglish,
	thornwickCollegeItalian,
	thornwickCollegeMixed
} from './thornwick-college.js';
import {
	valdoriaReachEnglish,
	valdoriaReachItalian,
	valdoriaReachMixed
} from './valdoria-reach.js';

/** The three sample worlds, each in English, in Italian and written in both. */
export const readingWorlds: readonly ReadingWorld[] = [
	valdoriaReachEnglish,
	valdoriaReachItalian,
	valdoriaReachMixed,
	brackwaterMireEnglish,
	brackwaterMireItalian,
	brackwaterMireMixed,
	thornwickCollegeEnglish,
	thornwickCollegeItalian,
	thornwickCollegeMixed
];
