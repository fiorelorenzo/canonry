import type { PropagationWorld } from '../../types.js';
import { brackwaterMireItalian, brackwaterMireMixed } from './brackwater-mire.js';
import { thornwickCollegeItalian, thornwickCollegeMixed } from './thornwick-college.js';
import { valdoriaReachItalian, valdoriaReachMixed } from './valdoria-reach.js';

/** The Italian and the mixed twin of every world of `propagationWorlds`, in its order. */
export const propagationTwins: PropagationWorld[] = [
	valdoriaReachItalian,
	valdoriaReachMixed,
	brackwaterMireItalian,
	brackwaterMireMixed,
	thornwickCollegeItalian,
	thornwickCollegeMixed
];
