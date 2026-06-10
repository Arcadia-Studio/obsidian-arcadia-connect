import { App, Modal, Notice, Setting } from 'obsidian';
import { validateLicense, LicenseStatus } from './license';
import { PREMIUM_PURCHASE_URL } from './types';

interface PremiumPlugin {
	settings: {
		licenseKey: string;
		licenseStatus: LicenseStatus | null;
		isPro: boolean;
	};
	saveSettings(): Promise<void>;
}

export class PremiumModal extends Modal {
	private plugin: PremiumPlugin;
	private featureName: string;
	private statusEl: HTMLElement | null = null;

	constructor(app: App, plugin: PremiumPlugin, featureName: string) {
		super(app);
		this.plugin = plugin;
		this.featureName = featureName;
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: 'Premium feature' });
		contentEl.createEl('p', {
			text: `${this.featureName} is part of Arcadia Connect premium.`,
		});
		contentEl.createEl('p', {
			text: 'Enter a license key to unlock all premium features, or purchase one below.',
			cls: 'setting-item-description',
		});

		let enteredKey = '';

		new Setting(contentEl)
			.setName('License key')
			.setDesc('Paste the key from your purchase email')
			.addText(text => {
				text
					.setPlaceholder('xxxx-xxxx-xxxx-xxxx')
					.onChange((value) => {
						enteredKey = value.trim();
					});
			})
			.addButton(btn => btn
				.setButtonText('Activate')
				.setCta()
				.onClick(() => {
					void (async () => {
						if (!enteredKey) {
							this.showStatus('Enter a license key first.');
							return;
						}
						btn.setButtonText('Checking...').setDisabled(true);
						const status = await validateLicense(enteredKey);
						btn.setButtonText('Activate').setDisabled(false);

						if (status.valid) {
							this.plugin.settings.licenseKey = enteredKey;
							this.plugin.settings.licenseStatus = status;
							this.plugin.settings.isPro = true;
							await this.plugin.saveSettings();
							new Notice('License activated. Premium features unlocked.');
							this.close();
						} else if (status.offline) {
							this.showStatus('Could not reach the license server. Check your connection and try again.');
						} else {
							this.showStatus('License key is invalid or expired. Check the key and try again.');
						}
					})();
				})
			);

		this.statusEl = contentEl.createEl('p', { cls: 'arcadia-license-status' });

		new Setting(contentEl)
			.addButton(btn => btn
				.setButtonText('Get premium')
				.onClick(() => {
					window.open(PREMIUM_PURCHASE_URL, '_blank');
				})
			);
	}

	private showStatus(message: string): void {
		if (this.statusEl) {
			this.statusEl.setText(message);
		}
	}

	onClose() {
		this.contentEl.empty();
	}
}
