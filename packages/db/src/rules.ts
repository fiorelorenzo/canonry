/**
 * What of this package a browser may import (LOR-2282): rules written without a table, a driver
 * or Drizzle. `client-weight.test.ts` in `apps/web` holds the client to it.
 */
export * from './schema/shipped-kinds.js';
export * from './schema/claim-interval.js';
export * from './schema/predicate.js';
export type {
	PredicateObjectKind,
	PredicateValueType,
	RelationCardinality
} from './schema/enums.js';
