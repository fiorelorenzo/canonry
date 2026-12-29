import { describe, expect, it } from 'vitest';
import { stripMentionSyntax } from './mentions.js';

describe('stripMentionSyntax', () => {
	it('reduces a mention to its bare name for a display excerpt', () => {
		expect(stripMentionSyntax('after [[The Sable Winter]]')).toBe('after The Sable Winter');
	});

	it('leaves text with no mention syntax unchanged', () => {
		expect(stripMentionSyntax('plain prose only')).toBe('plain prose only');
	});

	it('strips every mention in a span that quotes more than one', () => {
		expect(stripMentionSyntax('[[Aldric Vane]] and [[The Ashen Ledger]]')).toBe(
			'Aldric Vane and The Ashen Ledger'
		);
	});

	// LOR-2171: a quote is cut out of the uploaded file, in the file's own link syntax.
	it('says a labelled link as its label, and drops the brackets of one cut short', () => {
		expect(stripMentionSyntax('la [[La Bilancia|Bilancia di Madreperla]] viene portata')).toBe(
			'la Bilancia di Madreperla viene portata'
		);
		expect(stripMentionSyntax('La [[Gilda dei …')).toBe('La Gilda dei …');
		expect(stripMentionSyntax('la [[La Bilancia|Bilancia …')).toBe('la Bilancia …');
	});
});
