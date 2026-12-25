import { Injectable } from '@nestjs/common';
import { loadPackages, MARKETPLACE_DIR } from './package-loader.js';
import type { PluginPackage } from './package-loader.js';

/** The marketplace of this build, read once: a bad package stops the start. */
@Injectable()
export class PackagesService {
  private packages = loadPackages(MARKETPLACE_DIR);

  list(): PluginPackage[] {
    return this.packages;
  }

  find(id: string): PluginPackage | null {
    return this.packages.find((pkg) => pkg.id === id) ?? null;
  }

  /** Points the marketplace at the fake apps of a test. */
  overrideForTests(packages: PluginPackage[]): void {
    this.packages = packages;
  }
}
