import { App, Modal } from 'obsidian';

/**
 * Modal that asks for a person name. Replaces the previous hand-rolled
 * overlay so Escape handling, focus trapping, and theming come from
 * Obsidian's standard Modal.
 */
export class NamePromptModal extends Modal {
	private onSubmit: (value: string | null) => void;
	private submitted = false;

	constructor(app: App, onSubmit: (value: string | null) => void) {
		super(app);
		this.onSubmit = onSubmit;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: 'Create person note' });

		const input = contentEl.createEl('input', {
			cls: 'arcadia-connect-modal-input',
			attr: { type: 'text', placeholder: 'Full name' },
		});

		const buttons = contentEl.createDiv({ cls: 'arcadia-connect-modal-buttons' });

		const cancelBtn = buttons.createEl('button', { text: 'Cancel' });
		cancelBtn.addEventListener('click', () => this.close());

		const createBtn = buttons.createEl('button', { text: 'Create', cls: 'mod-cta' });

		const submit = (): void => {
			const value = input.value.trim();
			this.submitted = true;
			this.close();
			this.onSubmit(value || null);
		};

		createBtn.addEventListener('click', submit);
		input.addEventListener('keydown', (e) => {
			if (e.key === 'Enter') {
				e.preventDefault();
				submit();
			}
		});

		input.focus();
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.submitted) {
			this.submitted = true;
			this.onSubmit(null);
		}
	}
}

export function promptForPersonName(app: App): Promise<string | null> {
	return new Promise((resolve) => {
		new NamePromptModal(app, resolve).open();
	});
}
