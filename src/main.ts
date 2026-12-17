import { Plugin, WorkspaceLeaf, TFile, Notice, debounce } from 'obsidian';
import { ArcadiaConnectSettings, DEFAULT_SETTINGS, VIEW_TYPE_PEOPLE, VIEW_TYPE_TIMELINE, VIEW_TYPE_PIPELINE } from './types';
import { ArcadiaConnectSettingTab } from './settings';
import { PersonManager } from './person-manager';
import { MentionScanner } from './mention-scanner';
import { MentionPostProcessor } from './mention-postprocessor';
import { ProfileCard } from './profile-card';
import { PeopleView } from './people-view';
import { TimelineView } from './timeline-view';
import { PipelineView } from './pipeline-view';
import { createMentionExtension } from './mention-extension';
import { InteractionLoggerModal } from './interaction-logger';
import { FollowUpEngine } from './followup-engine';
import { AISuggestionModal } from './ai-enrichment';
import { PremiumModal } from './premium-modal';
import { validateLicense, isPremiumActive, isCacheValid, graceExpiryDate, LicenseStatus } from './license';
import { promptForPersonName } from './name-modal';

const LICENSE_RECHECK_INTERVAL_MS = 60 * 60 * 1000; // hourly; refetch only when the cached status is stale

export default class ArcadiaConnectPlugin extends Plugin {
	settings: ArcadiaConnectSettings = DEFAULT_SETTINGS;
	personManager!: PersonManager;
	mentionScanner!: MentionScanner;
	profileCard!: ProfileCard;
	followUpEngine!: FollowUpEngine;
	private mentionPostProcessor!: MentionPostProcessor;
	private offlineNoticeShown = false;
	/** People folder the indexes were last built for; used to skip needless rescans. */
	private indexedPeopleFolder = '';

	/**
	 * Re-renders open people panels. Debounced because metadata change
	 * events fire for every save of every note in the vault.
	 */
	private readonly refreshPeopleView = debounce(() => this.renderPeopleViews(), 250, true);

	/**
	 * Rebuilds the people and mention indexes. Debounced so a bulk rename,
	 * a sync burst, or typing in the people folder setting triggers one
	 * rescan instead of one per event or keystroke.
	 */
	private readonly scheduleRescan = debounce(() => this.rescanAll(), 500, true);

	async onload(): Promise<void> {
		await this.loadSettings();

		// Initialize core services
		this.personManager = new PersonManager(this.app, this.settings.peopleFolder);
		this.mentionScanner = new MentionScanner(this.app, this.settings.peopleFolder);
		this.profileCard = new ProfileCard(this.app);
		this.followUpEngine = new FollowUpEngine(this.personManager);
		this.mentionPostProcessor = new MentionPostProcessor(
			this.app,
			this.personManager,
			this.settings,
			this.profileCard
		);

		// Register settings tab
		this.addSettingTab(new ArcadiaConnectSettingTab(this.app, this));

		// Register views
		const isPremium = (): boolean => isPremiumActive(this.settings);

		this.registerView(VIEW_TYPE_PEOPLE, (leaf: WorkspaceLeaf) => {
			return new PeopleView(
				leaf,
				this.personManager,
				this.mentionScanner,
				this.profileCard
			);
		});

		this.registerView(VIEW_TYPE_TIMELINE, (leaf: WorkspaceLeaf) => {
			return new TimelineView(leaf, this.personManager, isPremium);
		});

		this.registerView(VIEW_TYPE_PIPELINE, (leaf: WorkspaceLeaf) => {
			return new PipelineView(leaf, this.personManager, isPremium);
		});

		// Register CM6 editor extension for @-mention autocomplete
		this.registerEditorExtension(
			createMentionExtension(this.personManager, this.settings)
		);

		// Register markdown post-processor for reading view
		this.registerMarkdownPostProcessor(
			this.mentionPostProcessor.getProcessor()
		);

		// Ribbon icons
		this.addRibbonIcon('users', 'People panel', () => { void this.activatePeopleView(); });
		this.addRibbonIcon('history', 'Interaction timeline', () => {
			if (!this.requirePremium('Interaction timeline')) return;
			void this.activateView(VIEW_TYPE_TIMELINE);
		});
		this.addRibbonIcon('kanban-square', 'Deal pipeline', () => {
			if (!this.requirePremium('Deal pipeline')) return;
			void this.activateView(VIEW_TYPE_PIPELINE);
		});

		// Add commands
		this.addCommand({
			id: 'open-people-panel',
			name: 'Open people panel',
			callback: () => {
				void this.activatePeopleView();
			},
		});

		this.addCommand({
			id: 'create-person-note',
			name: 'Create person note',
			callback: async () => {
				await this.createPersonNoteCommand();
			},
		});

		this.addCommand({
			id: 'mention-person',
			name: 'Mention person',
			editorCallback: (editor) => {
				// Insert @ trigger to activate autocomplete
				editor.replaceSelection(this.settings.triggerChar || '@');
			},
		});

		// CRM commands (premium)
		this.addCommand({
			id: 'open-timeline',
			name: 'Open interaction timeline',
			callback: () => {
				if (!this.requirePremium('Interaction timeline')) return;
				void this.activateView(VIEW_TYPE_TIMELINE);
			},
		});

		this.addCommand({
			id: 'open-pipeline',
			name: 'Open deal pipeline',
			callback: () => {
				if (!this.requirePremium('Deal pipeline')) return;
				void this.activateView(VIEW_TYPE_PIPELINE);
			},
		});

		this.addCommand({
			id: 'log-interaction',
			name: 'Log interaction',
			callback: () => {
				new InteractionLoggerModal(this.app, this.personManager, null, () => {
					this.refreshPeopleView();
				}).open();
			},
		});

		this.addCommand({
			id: 'ai-suggest-followup',
			name: 'Suggest AI follow-up for active contact',
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file) return false;
				const person = this.personManager.getAllPeople()
					.find(p => p.file.path === file.path);
				if (!person) return false;
				if (!checking) {
					if (!this.requirePremium('AI follow-up suggestions')) return true;
					new AISuggestionModal(this.app, person, this.personManager, this.settings).open();
				}
				return true;
			},
		});

		// Initialize after layout is ready
		this.app.workspace.onLayoutReady(() => {
			this.personManager.initialize();
			this.mentionScanner.buildIndex();
			this.indexedPeopleFolder = this.settings.peopleFolder;
			this.followUpEngine.start();
			void this.refreshLicenseIfStale();

			// Registered after layout ready: the vault fires 'create' for every
			// existing file while it loads, which would queue needless rescans.
			this.registerEvent(
				this.app.vault.on('create', (file) => {
					if (file instanceof TFile && this.personManager.isInPeopleFolder(file)) {
						// Rescan once the metadata cache has indexed the new note
						this.scheduleRescan();
					}
				})
			);

			this.registerEvent(
				this.app.vault.on('rename', (file) => {
					if (file instanceof TFile) {
						this.scheduleRescan();
					}
				})
			);
		});

		// Periodically revalidate the license while Obsidian stays open
		this.registerInterval(
			window.setInterval(() => { void this.refreshLicenseIfStale(); }, LICENSE_RECHECK_INTERVAL_MS)
		);

		// Watch for file changes to keep index updated
		this.registerEvent(
			this.app.metadataCache.on('changed', (file: TFile) => {
				if (this.personManager.isInPeopleFolder(file)) {
					this.personManager.updatePerson(file);
				}
				this.mentionScanner.onFileChange(file);
				this.refreshPeopleView();
			})
		);

		this.registerEvent(
			this.app.vault.on('delete', (file) => {
				if (file instanceof TFile) {
					if (this.personManager.isInPeopleFolder(file)) {
						this.personManager.removePerson(file);
					}
					this.mentionScanner.onFileDelete(file);
					this.refreshPeopleView();
				}
			})
		);
	}

	onunload(): void {
		this.refreshPeopleView.cancel();
		this.scheduleRescan.cancel();
		this.followUpEngine.stop();
		this.profileCard.destroy();
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);

		// Only a change of people folder invalidates the indexes; other
		// settings (license key, API keys, toggles) are read live.
		if (this.settings.peopleFolder !== this.indexedPeopleFolder) {
			this.scheduleRescan();
		}
	}

	private rescanAll(): void {
		this.personManager.setPeopleFolder(this.settings.peopleFolder);
		this.mentionScanner.setPeopleFolder(this.settings.peopleFolder);
		this.personManager.scanPeopleFolder();
		this.mentionScanner.buildIndex();
		this.indexedPeopleFolder = this.settings.peopleFolder;
		this.renderPeopleViews();
	}

	/**
	 * Returns true when premium features are available. Otherwise shows
	 * the upgrade modal for the named feature and returns false.
	 */
	requirePremium(featureName: string): boolean {
		if (isPremiumActive(this.settings)) return true;
		new PremiumModal(this.app, this, featureName).open();
		return false;
	}

	/**
	 * Revalidates the stored license key when the cached status is stale.
	 * Network failure keeps the last successful validation and applies the
	 * offline grace period; it never deactivates a previously valid license
	 * outright.
	 */
	private async refreshLicenseIfStale(): Promise<void> {
		const key = this.settings.licenseKey.trim();
		if (!key) return;
		const status = this.settings.licenseStatus;
		if (status && isCacheValid(status)) return;
		await this.refreshLicense();
	}

	async refreshLicense(): Promise<LicenseStatus | null> {
		const key = this.settings.licenseKey.trim();
		if (!key) {
			if (this.settings.isPro || this.settings.licenseStatus) {
				this.settings.isPro = false;
				this.settings.licenseStatus = null;
				await this.saveData(this.settings);
			}
			return null;
		}

		const previous = this.settings.licenseStatus;
		const status = await validateLicense(key);

		if (status.offline && previous) {
			// Carry over details from the last successful validation so the
			// grace period and settings display keep working offline
			status.lastValidated = previous.lastValidated ?? (previous.valid ? previous.lastChecked : undefined);
			status.customerEmail = previous.customerEmail;
			status.expiresAt = previous.expiresAt;
			status.instanceId = previous.instanceId;
		}

		this.settings.licenseStatus = status;
		this.settings.isPro = status.valid;
		await this.saveData(this.settings);

		if (status.offline && !this.offlineNoticeShown) {
			this.offlineNoticeShown = true;
			const expiry = graceExpiryDate(status);
			if (isPremiumActive(this.settings) && expiry) {
				new Notice(`Arcadia Connect: license server unreachable. Premium features stay active until ${expiry.toLocaleDateString()}.`);
			} else if (previous?.lastValidated) {
				new Notice('Arcadia Connect: license server unreachable and the offline grace period has ended. Premium features are paused until the license can be revalidated.');
			}
		}

		return status;
	}

	private async activatePeopleView(): Promise<void> {
		return this.activateView(VIEW_TYPE_PEOPLE);
	}

	async activateView(viewType: string): Promise<void> {
		const existing = this.app.workspace.getLeavesOfType(viewType);
		if (existing.length > 0) {
			void this.app.workspace.revealLeaf(existing[0]);
			return;
		}
		const leaf = this.app.workspace.getRightLeaf(false);
		if (leaf) {
			await leaf.setViewState({ type: viewType, active: true });
			void this.app.workspace.revealLeaf(leaf);
		}
	}

	private renderPeopleViews(): void {
		const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_PEOPLE);
		for (const leaf of leaves) {
			const view = leaf.view;
			if (view instanceof PeopleView) {
				view.renderList();
			}
		}
	}

	private async createPersonNoteCommand(): Promise<void> {
		const name = await promptForPersonName(this.app);
		if (!name) return;

		try {
			const file = await this.personManager.createPersonNote(name);
			await this.app.workspace.openLinkText(file.path, '', false);
		} catch (err) {
			console.error('Arcadia Connect: could not create person note', err);
			new Notice('Could not create the person note. Check the people folder setting.');
		}
	}
}
