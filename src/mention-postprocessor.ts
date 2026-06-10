import { App, MarkdownPostProcessorContext } from 'obsidian';
import { PersonManager } from './person-manager';
import { ArcadiaConnectSettings } from './types';
import { ProfileCard } from './profile-card';

export class MentionPostProcessor {
	private app: App;
	private personManager: PersonManager;
	private settings: ArcadiaConnectSettings;
	private profileCard: ProfileCard;

	constructor(
		app: App,
		personManager: PersonManager,
		settings: ArcadiaConnectSettings,
		profileCard: ProfileCard
	) {
		this.app = app;
		this.personManager = personManager;
		this.settings = settings;
		this.profileCard = profileCard;
	}

	getProcessor() {
		return (el: HTMLElement, _ctx: MarkdownPostProcessorContext) => {
			this.processElement(el);
		};
	}

	private processElement(el: HTMLElement): void {
		const trigger = this.settings.triggerChar || '@';

		// Find text nodes containing @mentions that aren't already inside links
		const walker = activeDocument.createTreeWalker(
			el,
			NodeFilter.SHOW_TEXT,
			{
				acceptNode: (node) => {
					const parent = node.parentElement;
					if (!parent) return NodeFilter.FILTER_REJECT;
					// Skip if already inside a link or our styled span
					if (
						parent.tagName === 'A' ||
						parent.closest('a') ||
						parent.classList.contains('arcadia-connect-mention')
					) {
						return NodeFilter.FILTER_REJECT;
					}
					if (node.textContent && node.textContent.includes(trigger)) {
						return NodeFilter.FILTER_ACCEPT;
					}
					return NodeFilter.FILTER_REJECT;
				},
			}
		);

		const textNodes: Text[] = [];
		let node: Node | null;
		while ((node = walker.nextNode())) {
			textNodes.push(node as Text);
		}

		for (const textNode of textNodes) {
			this.processMentionsInText(textNode, trigger);
		}
	}

	private processMentionsInText(textNode: Text, trigger: string): void {
		const text = textNode.textContent;
		if (!text) return;

		// Match @PersonName patterns (word boundary, not in email).
		// A capture group is used instead of a lookbehind because lookbehind
		// is unsupported on older iOS WebKit and would throw on mobile.
		const escapedTrigger = trigger.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const regex = new RegExp(
			`(^|[\\s([{,;:!?])${escapedTrigger}([A-Z][a-zA-Z]*(?:\\s[A-Z][a-zA-Z]*)*)`,
			'g'
		);

		const matches: { index: number; fullMatch: string; name: string }[] = [];
		let match: RegExpExecArray | null;

		while ((match = regex.exec(text)) !== null) {
			const prefixLength = match[1].length;

			// The pattern may capture trailing capitalized words that are not
			// part of the name; trim words until a known person matches.
			let name = match[2];
			while (name && !this.personManager.getPersonByName(name)) {
				const cut = name.lastIndexOf(' ');
				name = cut === -1 ? '' : name.slice(0, cut);
			}
			if (!name) continue;

			const fullMatch = trigger + name;
			matches.push({
				index: match.index + prefixLength,
				fullMatch,
				name,
			});
			// Resume scanning right after the matched name so a following
			// mention in the over-matched tail is not skipped
			regex.lastIndex = match.index + prefixLength + fullMatch.length;
		}

		if (matches.length === 0) return;

		const parent = textNode.parentNode;
		if (!parent) return;

		const fragment = createFragment();
		let lastIndex = 0;

		for (const m of matches) {
			// Text before this match
			if (m.index > lastIndex) {
				fragment.appendText(text.slice(lastIndex, m.index));
			}

			// Create the styled mention span
			const span = fragment.createSpan({
				cls: 'arcadia-connect-mention',
				text: m.fullMatch,
				attr: { 'data-person-name': m.name },
			});

			// Click to navigate
			span.addEventListener('click', (e) => {
				e.preventDefault();
				const person = this.personManager.getPersonByName(m.name);
				if (person) {
					void this.app.workspace.openLinkText(person.file.path, '', false);
				}
			});

			// Hover to show profile card
			if (this.settings.showHoverCard) {
				span.addEventListener('mouseenter', (_e) => {
					const person = this.personManager.getPersonByName(m.name);
					if (person) {
						this.profileCard.show(person, span);
					}
				});

				span.addEventListener('mouseleave', () => {
					this.profileCard.scheduleHide();
				});
			}

			lastIndex = m.index + m.fullMatch.length;
		}

		// Remaining text
		if (lastIndex < text.length) {
			fragment.appendText(text.slice(lastIndex));
		}

		parent.replaceChild(fragment, textNode);
	}
}
