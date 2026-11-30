import * as path from 'path';
import type { MultiProjectResult } from '@snyk/cli-interface/legacy/plugin';
import * as subProcess from '../../../lib/sub-process';
import { inspect } from '../../../lib/index';

jest.mock('../../../lib/sub-process');

const mockedExecute = subProcess.execute as jest.MockedFunction<
  typeof subProcess.execute
>;

const gcLineInDigraph =
  '[4.326s][info][gc] GC(9) Pause Young (Normal) (G1 Evacuation Pause) 114M->38M(232M) 8.879ms';

const dependencyTreeStdoutWithGc = `[INFO] Scanning for projects...
[INFO]
[INFO] --------------------< io.snyk.example:test-project >--------------------
[INFO] Building Test project 1.0-SNAPSHOT
[INFO] --------------------------------[ jar ]---------------------------------
[INFO]
[INFO] --- dependency:3.9.0:tree (default-cli) @ test-project ---
[INFO] digraph "io.snyk.example:test-project:jar:1.0-SNAPSHOT" {
[INFO] 	"io.snyk.example:test-project:jar:1.0-SNAPSHOT" -> "axis:axis:jar:1.4:compile" ;
${gcLineInDigraph}
[INFO] 	"axis:axis:jar:1.4:compile" -> "org.apache.axis:axis-jaxrpc:jar:1.4:compile" ;
[INFO]  }
[INFO] ------------------------------------------------------------------------
[INFO] BUILD SUCCESS
[INFO] ------------------------------------------------------------------------`;

test('inspect returns a dependency graph when JVM GC output is inside the tree digraph', async () => {
  // This mock cannot prove real JVM line interleaving, which stream sub-process.ts
  // reads, or the exact Maven arguments built for dependency:tree.
  mockedExecute
    .mockResolvedValueOnce('Apache Maven 3.9.9\nJava version: 17')
    .mockResolvedValueOnce(dependencyTreeStdoutWithGc);

  const result = (await inspect(
    path.join(__dirname, '../../fixtures/test-project'),
    'pom.xml',
    { mavenSkipWrapper: true },
  )) as MultiProjectResult;

  const depGraph = result.scannedProjects[0].depGraph;
  expect(depGraph).toBeDefined();
  const names = depGraph!.getPkgs().map((pkg) => pkg.name);

  expect(names.sort()).toEqual(
    [
      'io.snyk.example:test-project',
      'axis:axis',
      'org.apache.axis:axis-jaxrpc',
    ].sort(),
  );
});
