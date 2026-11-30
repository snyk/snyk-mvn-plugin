import * as path from 'path';
import { legacyPlugin } from '@snyk/cli-interface';
import * as subProcess from '../../../lib/sub-process';
import { inspect } from '../../../lib/index';

jest.mock('../../../lib/sub-process');

const mockedExecute = subProcess.execute as jest.MockedFunction<
  typeof subProcess.execute
>;

const MAVEN_VERSION_STDOUT = `Apache Maven 3.9.11 (2f33e036c0f5b74c99be0a57c3e94ee4e8ab4ea2)
Maven home: /usr/share/maven
Java version: 17.0.16, vendor: Eclipse Adoptium
Java home: /opt/java/openjdk
Default locale: en_US, platform encoding: UTF-8
OS name: "linux", version: "6.12.113+", arch: "amd64", family: "unix"
`;

function buildDependencyTreeStdout(gcLine: string | null): string {
  const edges = `[INFO] digraph "io.snyk:p:jar:1.0.0" {
[INFO] \t"io.snyk:p:jar:1.0.0" -> "a:b:jar:1.0.0:compile" ;
${gcLine ? `${gcLine}\n` : ''}[INFO] \t"io.snyk:p:jar:1.0.0" -> "c:d:jar:1.0.0:compile" ;
[INFO]  }
[INFO] ------------------------------------------------------------------------
[INFO] BUILD SUCCESS
[INFO] ------------------------------------------------------------------------`;

  return `[INFO] Scanning for projects...
[INFO]
[INFO] -----------------------< io.snyk:p >-----------------------
[INFO] Building p 1.0.0
[INFO] --------------------------------[ jar ]---------------------------------
[INFO]
[INFO] --- dependency:3.9.0:tree (default-cli) @ p ---
${edges}
`;
}

function depGraphFromInspect(result: legacyPlugin.InspectResult) {
  if (!legacyPlugin.isMultiResult(result)) {
    throw new Error('expected multi inspect result');
  }
  return result.scannedProjects[0].depGraph!;
}

function sortedMavenPkgNames(result: legacyPlugin.InspectResult): string[] {
  const depGraph = depGraphFromInspect(result);
  return [
    `${depGraph.rootPkg.name}@${depGraph.rootPkg.version}`,
    ...depGraph.getDepPkgs().map((pkg) => `${pkg.name}@${pkg.version}`),
  ].sort();
}

describe('inspect() with JVM GC lines in dependency:tree stdout', () => {
  const pomPath = path.join(__dirname, '../../fixtures/test-project/pom.xml');
  let controlGraphJson: ReturnType<
    NonNullable<ReturnType<typeof depGraphFromInspect>['toJSON']>
  >;

  beforeAll(async () => {
    mockedExecute.mockImplementation(async (_cmd, args) => {
      if (args.includes('--version')) {
        return MAVEN_VERSION_STDOUT;
      }
      if (args.some((a) => String(a).includes('tree'))) {
        return buildDependencyTreeStdout(null);
      }
      throw new Error(`Unexpected mvn invocation: ${args.join(' ')}`);
    });
    const control = await inspect('.', pomPath);
    controlGraphJson = depGraphFromInspect(control).toJSON();
  });

  afterEach(() => jest.clearAllMocks());

  test.each([
    {
      label: 'no GC line (control)',
      gcLine: null as string | null,
    },
    {
      label: 'customer-style GC pause line',
      gcLine:
        '[4.326s][info][gc] GC(9) Pause Young (Normal) (G1 Evacuation Pause) 114M->38M(232M) 8.879ms',
    },
    {
      label: '[1ms] timing decorator',
      gcLine: '[1ms][info][gc] Using G1',
    },
    {
      label: 'padded gc tag',
      gcLine: '[0.002s][info][gc     ] Using G1',
    },
  ])('$label', async ({ gcLine }) => {
    mockedExecute.mockImplementation(async (_cmd, args) => {
      if (args.includes('--version')) {
        return MAVEN_VERSION_STDOUT;
      }
      if (args.some((a) => String(a).includes('tree'))) {
        return buildDependencyTreeStdout(gcLine);
      }
      throw new Error(`Unexpected mvn invocation: ${args.join(' ')}`);
    });

    const result = await inspect('.', pomPath);
    const depGraph = depGraphFromInspect(result);
    expect(sortedMavenPkgNames(result).length).toBe(3);
    expect(depGraph.toJSON()).toEqual(controlGraphJson);
  });
});