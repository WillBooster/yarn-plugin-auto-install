/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */

/** The part of Yarn's project that this plugin reads. Depending on `@yarnpkg/core` for its types would also lock its vulnerable `tar`. */
interface Project {
  cwd: string;
  workspaces: readonly { cwd: string }[];
}

export default {
  name: 'plugin-auto-install',
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  factory: (importPackage: (name: string) => any) => {
    // eslint-disable-next-line @typescript-eslint/naming-convention
    const child_process = importPackage('child_process');
    const crypto = importPackage('crypto');
    const fs = importPackage('fs');
    const path = importPackage('path');

    const prefix = `plugin-auto-install v${process.env.VERSION}`;
    let installing = false;
    let lastHash = '';

    const hooks = {
      validateProject(project: Project) {
        installing = true;
        const hash = calcPackageHash(project);
        if (hash && hash === readPackageHash(project)) return;

        writePackageHash(hash, project);
      },
      afterAllInstalled(project: Project) {
        installing = false;
        const hash = calcPackageHash(project);
        if (hash && hash === readPackageHash(project)) return;

        writePackageHash(hash, project);
      },
      // eslint-disable-next-line @typescript-eslint/require-await
      async setupScriptEnvironment(project: Project, env: NodeJS.ProcessEnv) {
        if (installing) return;

        try {
          const hash = calcPackageHash(project);
          if (hash && hash === readPackageHash(project)) return;

          // Update hash to avoid an infinite loop
          if (!writePackageHash(hash, project)) return;

          // Note: we cannot print anything because yarn probably takes over the standard output.
          console.info(`${prefix} is running 'yarn install' due to dependency changes.`);
          child_process.spawnSync('yarn', ['install'], { cwd: project.cwd, env });
          console.info(`${prefix} finished 'yarn install'.`);
        } catch {
          // do nothing
        }
      },
    };

    function calcPackageHash(project: Project): string | undefined {
      try {
        const hash = crypto.createHash('sha256');
        const yarnLockFile = path.join(project.cwd, 'yarn.lock');
        const stat = fs.statSync(yarnLockFile, { throwIfNoEntry: false });
        if (stat) {
          hash.update(fs.readFileSync(yarnLockFile, 'utf8'));
        }

        // eslint-disable-next-line unicorn/no-array-sort
        for (const workspacePath of project.workspaces.map((w) => w.cwd).sort()) {
          const packageJsonFile = path.join(workspacePath, 'package.json');
          const packageJson = JSON.parse(fs.readFileSync(packageJsonFile, 'utf8'));
          const depsKeys = Object.keys(packageJson).filter((key) => key.endsWith('ependencies'));
          const deps: string[] = [];
          for (const key of depsKeys) {
            deps.push(...Object.entries(packageJson[key]).map(([name, ver]) => `${name}: ${ver}`));
          }
          // eslint-disable-next-line unicorn/no-array-sort
          hash.update(deps.sort().join(','));
        }
        return hash.digest('hex');
      } catch {
        // do nothing
      }
    }

    function readPackageHash(project: Project): string | undefined {
      try {
        const hashDir = getHashDirPath(project);
        return fs.readFileSync(path.join(hashDir, 'hash'), 'utf8');
      } catch {
        // do nothing
      }
    }

    function writePackageHash(hash: string | undefined, project: Project): boolean {
      if (!hash || hash === lastHash) return false;

      try {
        const hashDir = getHashDirPath(project);
        fs.mkdirSync(hashDir, { recursive: true });
        fs.writeFileSync(path.join(hashDir, 'hash'), hash);
        fs.writeFileSync(path.join(hashDir, '.gitignore'), '.gitignore\nhash');
        console.info(`${prefix} updated dependency hash: ${hash}`);
        lastHash = hash;
      } catch {
        // do nothing
      }
      return true;
    }

    function getHashDirPath(project: Project): string {
      return path.join(project.cwd, '.yarn', 'plugins', 'plugin-auto-install');
    }
    return { hooks };
  },
};
