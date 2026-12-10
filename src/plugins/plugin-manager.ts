import { watch, type FSWatcher } from 'node:fs';
import { mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { logger as defaultLogger } from '../utils/logger.js';
import type {
  CommandPlugin,
  PluginResponse,
  PluginServices,
} from './plugin.types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCommandPlugin(value: unknown): value is CommandPlugin {
  if (!isRecord(value)) return false;
  const validGroupCommands = value.requiresGroupMetadata === undefined ||
    (Array.isArray(value.requiresGroupMetadata) &&
      value.requiresGroupMetadata.every(
        (command) => typeof command === 'string' && Array.isArray(value.commands) &&
          value.commands.includes(command)
      ));
  return typeof value.name === 'string' &&
    value.name.length > 0 &&
    Array.isArray(value.commands) &&
    value.commands.length > 0 &&
    value.commands.every(
      (command) => typeof command === 'string' && /^[a-z0-9][a-z0-9_-]*$/i.test(command)
    ) &&
    validGroupCommands &&
    typeof value.handle === 'function';
}

export class PluginManager {
  private readonly pluginsByFile = new Map<string, CommandPlugin>();
  private readonly commandOwners = new Map<string, string>();
  private watcher: FSWatcher | null = null;
  private startPromise: Promise<void> | null = null;
  private reloadTimer: ReturnType<typeof setTimeout> | null = null;
  private moduleVersion = 0;
  private reloadTail: Promise<void> = Promise.resolve();

  constructor(
    private readonly directory = path.resolve(process.cwd(), 'src', 'plugins'),
    private readonly log = defaultLogger
  ) {}

  async start(): Promise<void> {
    if (!this.startPromise) {
      this.startPromise = this.initialize().catch((error: unknown) => {
        this.startPromise = null;
        throw error;
      });
    }
    await this.startPromise;
  }

  async stop(): Promise<void> {
    this.watcher?.close();
    this.watcher = null;
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    this.reloadTimer = null;
    this.startPromise = null;
    this.pluginsByFile.clear();
    this.commandOwners.clear();
  }

  async dispatch(
    command: string,
    context: Parameters<CommandPlugin['handle']>[0],
    services: PluginServices
  ): Promise<PluginResponse | null> {
    await this.start();
    const owner = this.commandOwners.get(command.toLowerCase());
    if (!owner) return null;
    const plugin = this.pluginsByFile.get(owner);
    if (!plugin) return null;
    return plugin.handle(context, services);
  }

  async getCommands(): Promise<string[]> {
    await this.start();
    return [...this.commandOwners.keys()].sort();
  }

  requiresGroupMetadata(command: string): boolean {
    const owner = this.commandOwners.get(command.toLowerCase());
    const plugin = owner ? this.pluginsByFile.get(owner) : undefined;
    return plugin?.requiresGroupMetadata?.some(
      (groupCommand) => groupCommand.toLowerCase() === command.toLowerCase()
    ) || false;
  }

  private async initialize(): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    this.watcher = watch(this.directory, (_eventType, fileName) => {
      if (!fileName) return;
      const changedName = fileName.toString();
      if (changedName.endsWith('.ts')) this.scheduleReload();
    });
    this.watcher.on('error', (error) => {
      this.log.error({ err: error, directory: this.directory }, 'Plugin watcher mengalami error');
    });

    await this.reloadPlugins();
    this.log.info({ count: this.pluginsByFile.size, directory: this.directory }, 'Plugin command dimuat');
  }

  private scheduleReload(): void {
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = null;
      const reload = this.reloadTail.then(() => this.reloadPlugins());
      this.reloadTail = reload.catch((error: unknown) => {
        this.log.error({ err: error, directory: this.directory }, 'Gagal memuat ulang plugin');
      });
    }, 150);
    this.reloadTimer.unref();
  }

  private async reloadPlugins(): Promise<void> {
    const entries = await readdir(this.directory, { withFileTypes: true });
    const files = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.plugin.ts'))
      .map((entry) => entry.name)
      .sort();
    const present = new Set(files);

    for (const fileName of files) {
      await this.reloadPlugin(fileName);
    }
    for (const fileName of this.pluginsByFile.keys()) {
      if (!present.has(fileName)) this.unloadPlugin(fileName);
    }
  }

  private async reloadPlugin(fileName: string): Promise<void> {
    const filePath = path.join(this.directory, fileName);
    try {
      const fileStat = await stat(filePath);
      if (!fileStat.isFile()) {
        this.unloadPlugin(fileName);
        return;
      }

      this.moduleVersion++;
      const moduleUrl = `${pathToFileURL(filePath).href}?version=${this.moduleVersion}`;
      const module: unknown = await import(moduleUrl);
      const pluginExport = isRecord(module) ? module.default : undefined;
      if (!isCommandPlugin(pluginExport)) {
        throw new Error('Plugin harus mengekspor default object berisi name, commands, dan handle().');
      }

      const previous = this.pluginsByFile.get(fileName);
      const normalizedCommands = pluginExport.commands.map((command) => command.toLowerCase());
      if (new Set(normalizedCommands).size !== normalizedCommands.length) {
        throw new Error(`Plugin "${pluginExport.name}" memiliki command duplikat.`);
      }
      for (const command of normalizedCommands) {
        const owner = this.commandOwners.get(command);
        if (owner && owner !== fileName) {
          throw new Error(`Command "${command}" sudah didaftarkan plugin ${owner}.`);
        }
      }
      for (const [otherFile, otherPlugin] of this.pluginsByFile) {
        if (otherFile !== fileName && otherPlugin.name === pluginExport.name) {
          throw new Error(`Nama plugin "${pluginExport.name}" sudah digunakan oleh ${otherFile}.`);
        }
      }

      if (previous) this.unloadPlugin(fileName);
      this.pluginsByFile.set(fileName, pluginExport);
      for (const command of normalizedCommands) {
        this.commandOwners.set(command, fileName);
      }
      this.log.info({ plugin: pluginExport.name, commands: normalizedCommands }, 'Plugin dimuat');
    } catch (error) {
      this.log.error({ err: error, pluginFile: fileName }, 'Plugin tidak dapat dimuat');
    }
  }

  private unloadPlugin(fileName: string): void {
    const plugin = this.pluginsByFile.get(fileName);
    if (!plugin) return;
    for (const command of plugin.commands) {
      if (this.commandOwners.get(command.toLowerCase()) === fileName) {
        this.commandOwners.delete(command.toLowerCase());
      }
    }
    this.pluginsByFile.delete(fileName);
    this.log.info({ plugin: plugin.name }, 'Plugin dilepas');
  }
}

export const commandPluginManager = new PluginManager();
