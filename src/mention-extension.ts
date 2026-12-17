import { EditorView } from '@codemirror/view';
import {
	CompletionContext,
	CompletionResult,
	Completion,
	autocompletion,
	pickedCompletion,
} from '@codemirror/autocomplete';
import { Notice, normalizePath } from 'obsidian';
import { PersonManager, sanitizePersonName } from './person-manager';
import { ArcadiaConnectSettings } from './types';

function buildWikilink(peopleFolder: string, name: string, trigger: string): string {
	// Normalize the same way PersonManager does when it creates the note,
	// so the link always points at the file that gets created
	const peoplePath = normalizePath(peopleFolder);
	const target = peoplePath && peoplePath !== '/' ? `${peoplePath}/${name}` : name;
	return `[[${target}|${trigger}${name}]]`;
}

export function createMentionExtension(
	personManager: PersonManager,
	settings: ArcadiaConnectSettings
) {
	return autocompletion({
		override: [
			(context: CompletionContext): CompletionResult | null => {
				return mentionCompletionSource(context, personManager, settings);
			},
		],
		defaultKeymap: true,
	});
}

function mentionCompletionSource(
	context: CompletionContext,
	personManager: PersonManager,
	settings: ArcadiaConnectSettings
): CompletionResult | null {
	const trigger = settings.triggerChar || '@';

	const line = context.state.doc.lineAt(context.pos);
	const lineText = line.text;
	const cursorInLine = context.pos - line.from;

	// Find the @ trigger before the cursor
	let triggerPos = -1;
	for (let i = cursorInLine - 1; i >= 0; i--) {
		if (lineText[i] === trigger) {
			// Check it's at word boundary (start of line or preceded by whitespace/punctuation)
			if (i === 0 || /[\s([{,;:!?]/.test(lineText[i - 1])) {
				triggerPos = i;
			}
			break;
		}
		// Stop searching if we hit whitespace (the @ must be contiguous with query)
		if (/\s/.test(lineText[i])) {
			break;
		}
	}

	if (triggerPos === -1) {
		return null;
	}

	const query = lineText.slice(triggerPos + 1, cursorInLine);
	const from = line.from + triggerPos;

	// Don't trigger inside emails (check for alphanumeric before @)
	if (triggerPos > 0 && /[a-zA-Z0-9._-]/.test(lineText[triggerPos - 1])) {
		return null;
	}

	const people = query
		? personManager.fuzzyMatch(query)
		: personManager.getAllPeople();

	if (people.length === 0 && !settings.autoCreatePerson) {
		return null;
	}

	const options: Completion[] = people.map(person => ({
		label: `${trigger}${person.name}`,
		detail: person.organization || person.relationshipType || '',
		info: person.role || undefined,
		type: 'text',
		apply: (view: EditorView, completion: Completion, from: number, to: number) => {
			const wikilink = buildWikilink(settings.peopleFolder, person.name, trigger);
			view.dispatch({
				changes: { from, to, insert: wikilink },
				annotations: pickedCompletion.of(completion),
			});
		},
	}));

	// Add "Create new person" option if auto-create is enabled and query is non-empty
	if (settings.autoCreatePerson && query && query.length > 0) {
		const exists = people.some(p => p.name.toLowerCase() === query.toLowerCase());
		if (!exists) {
			options.push({
				label: `${trigger}${query} (new)`,
				detail: 'Create new person note',
				type: 'text',
				boost: -1,
				apply: (view: EditorView, completion: Completion, from: number, to: number) => {
					const capitalized = query.charAt(0).toUpperCase() + query.slice(1);
					const name = sanitizePersonName(capitalized);
					if (!name) return;
					const wikilink = buildWikilink(settings.peopleFolder, name, trigger);
					view.dispatch({
						changes: { from, to, insert: wikilink },
						annotations: pickedCompletion.of(completion),
					});
					// Create the person note asynchronously
					personManager.createPersonNote(name).catch((err) => {
						console.error('Arcadia Connect: could not create person note', err);
						new Notice(`Could not create a note for ${name}. Check the people folder setting.`);
					});
				},
			});
		}
	}

	return {
		from,
		options,
		filter: false,
	};
}
