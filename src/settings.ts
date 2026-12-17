import { App, Notice, PluginSettingTab, Setting } from 'obsidian';
import type ArcadiaConnectPlugin from './main';
import { ArcadiaConnectSettings, PREMIUM_PURCHASE_URL } from './types';
import { isPremiumActive, graceExpiryDate } from './license';

export class ArcadiaConnectSettingTab extends PluginSettingTab {
	plugin: ArcadiaConnectPlugin;

	constructor(app: App, plugin: ArcadiaConnectPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName('People folder')
			.setDesc('Folder where person notes are stored (relative to vault root).')
			.addText(text => text
				.setPlaceholder('People/')
				.setValue(this.plugin.settings.peopleFolder)
				.onChange(async (value) => {
					this.plugin.settings.peopleFolder = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Trigger character')
			.setDesc('Character that triggers the @-mention autocomplete.')
			.addText(text => {
				// The editor autocomplete matches a single character, so a
				// longer value would silently disable mentions
				text.inputEl.maxLength = 1;
				text
					.setPlaceholder('@')
					.setValue(this.plugin.settings.triggerChar)
					.onChange(async (value) => {
						this.plugin.settings.triggerChar = value.trim().charAt(0) || '@';
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName('Show hover card')
			.setDesc('Show a mini profile card when hovering over @-mentions.')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.showHoverCard)
				.onChange(async (value) => {
					this.plugin.settings.showHoverCard = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Auto-create person note')
			.setDesc('Automatically create a person note when mentioning someone new.')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.autoCreatePerson)
				.onChange(async (value) => {
					this.plugin.settings.autoCreatePerson = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl).setName('License').setHeading();
		containerEl.createEl('p', {
			text: 'Premium unlocks the deal pipeline, the interaction timeline, and AI follow-up suggestions.',
			cls: 'setting-item-description',
		});

		const status = this.plugin.settings.licenseStatus;
		const premiumActive = isPremiumActive(this.plugin.settings);

		let statusDesc: string;
		if (status?.valid) {
			statusDesc = `Active${status.customerEmail ? ` (${status.customerEmail})` : ''}${status.expiresAt ? `, expires ${status.expiresAt}` : ''}`;
		} else if (status?.offline && premiumActive) {
			const expiry = graceExpiryDate(status);
			statusDesc = `Active (license server unreachable, grace period until ${expiry ? expiry.toLocaleDateString() : 'revalidation'})`;
		} else if (status?.offline) {
			statusDesc = 'Could not reach the license server. Premium features are paused until the license can be revalidated.';
		} else if (status) {
			statusDesc = 'Invalid or expired. Check your key and click validate.';
		} else {
			statusDesc = 'No active license. Enter your license key and click validate.';
		}

		containerEl.createEl('p', {
			text: `License status: ${statusDesc}`,
			cls: premiumActive ? 'mod-success' : 'mod-warning',
		});

		new Setting(containerEl)
			.setName('License key')
			.setDesc('Enter your license key to activate premium features.')
			.addText(text => {
				text
					.setPlaceholder('xxxx-xxxx-xxxx-xxxx')
					.setValue(this.plugin.settings.licenseKey)
					.onChange(async (value) => {
						this.plugin.settings.licenseKey = value.trim();
						await this.plugin.saveSettings();
					});
			})
			.addButton(btn => btn
				.setButtonText('Validate')
				.setCta()
				.onClick(async () => {
					const key = this.plugin.settings.licenseKey.trim();
					if (!key) {
						new Notice('Enter a license key first.');
						return;
					}
					btn.setButtonText('Checking...').setDisabled(true);
					const result = await this.plugin.refreshLicense();
					btn.setButtonText('Validate').setDisabled(false);
					if (result?.valid) {
						new Notice('License validated. Premium features unlocked.');
					} else if (result?.offline) {
						new Notice('Could not reach the license server. Check your connection and try again.');
					} else {
						new Notice('License key is invalid or expired.');
					}
					this.display();
				})
			);

		new Setting(containerEl)
			.addButton(btn => btn
				.setButtonText('Get premium')
				.onClick(() => {
					window.open(PREMIUM_PURCHASE_URL, '_blank');
				})
			);

		// ----- AI Enrichment -----
		new Setting(containerEl).setName('AI enrichment').setHeading();
		containerEl.createEl('p', {
			text: 'Bring your own API key to unlock AI-powered follow-up suggestions. Keys are stored locally in your vault settings and never sent to our servers.',
			cls: 'setting-item-description',
		});

		new Setting(containerEl)
			.setName('AI provider')
			.addDropdown(dd => dd
				.addOption('anthropic', 'Anthropic')
				.addOption('openai', 'OpenAI')
				.setValue(this.plugin.settings.aiProvider)
				.onChange(async (value) => {
					this.plugin.settings.aiProvider = value as ArcadiaConnectSettings['aiProvider'];
					await this.plugin.saveSettings();
					this.display(); // re-render to show/hide relevant key field
				})
			);

		if (this.plugin.settings.aiProvider === 'anthropic') {
			new Setting(containerEl)
				.setName('API key')
				.setDesc('Enter your API key for this provider')
				.addText(text => text
					.setPlaceholder('sk-ant-...')
					.setValue(this.plugin.settings.anthropicApiKey)
					.onChange(async (value) => {
						this.plugin.settings.anthropicApiKey = value.trim();
						await this.plugin.saveSettings();
					})
				);
		} else {
			new Setting(containerEl)
				.setName('API key')
				.setDesc('Enter your API key for this provider')
				.addText(text => text
					.setPlaceholder('sk-...')
					.setValue(this.plugin.settings.openaiApiKey)
					.onChange(async (value) => {
						this.plugin.settings.openaiApiKey = value.trim();
						await this.plugin.saveSettings();
					})
				);

			new Setting(containerEl)
				.setName('Model')
				.addDropdown(dd => dd
					.addOption('gpt-4o-mini', 'GPT-4o-mini (fast, cheap)')
					.addOption('gpt-4o', 'GPT-4o (best quality)')
					.addOption('gpt-4-turbo', 'GPT-4-turbo')
					.setValue(this.plugin.settings.openaiModel)
					.onChange(async (value) => {
						this.plugin.settings.openaiModel = value;
						await this.plugin.saveSettings();
					})
				);
		}
	}
}
