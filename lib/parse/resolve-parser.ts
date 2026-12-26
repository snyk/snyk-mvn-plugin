import { MavenStdoutFilter } from './stdout-filter';

export interface ResolvedVersion {
  groupId: string;
  artifactId: string;
  version: string;
  scope?: string;
  type?: string;
  classifier?: string;
  projectId?: string;
}

/**
 * Parse Maven dependency:resolve output to extract resolved versions
 *
 * Handles both simple and aggregate project outputs:
 * - Simple: Single project with resolved dependencies
 * - Aggregate: Multiple projects with their respective resolved dependencies
 *
 * Example input:
 * [INFO] The following files have been resolved:
 * [INFO]    org.jboss.resteasy:resteasy-core:jar:7.0.0.Beta1:compile -- module resteasy.core (auto)
 * [INFO]    org.jboss.logging:jboss-logging:jar:3.6.1.Final:compile -- module org.jboss.logging
 */
// Modern Maven project header: [INFO] --------------------< groupId:artifactId >---------------------
const projectHeaderRegex = /\[INFO\]\s*[-<]+\s*<([^>]+)>\s*[-<]+/;
// Older Maven: resolve goal line with @ module-name, e.g.
// "--- maven-dependency-plugin:3.6.1:resolve (default-cli) @ module-web ---"
const oldProjectHeaderRegex =
  /\[INFO\]\s*---\s*maven-dependency-plugin[^@]*@\s*([^-\s]+)\s*---/;
// Dependency resolution line: groupId:artifactId:type[:classifier]:version[:scope]
const dependencyLineRegex =
  /\[INFO\]\s+([a-zA-Z0-9._-]+:[a-zA-Z0-9._-]+:[a-zA-Z0-9._-]+(?::[a-zA-Z0-9._-]+){1,3})(?:\s+--\s+module\s+.+)?$/;

/**
 * Stdout collector for `mvn dependency:resolve`. Keeps the full output below
 * the threshold; past it, keeps only the lines parseResolveResult reads
 * (project headers and dependency lines), so it returns the same result.
 */
export class DependencyResolveStdoutFilter extends MavenStdoutFilter {
  protected keepLine(content: string): boolean {
    const trimmedLine = content.trim();
    return (
      trimmedLine.startsWith('[INFO]') &&
      (projectHeaderRegex.test(trimmedLine) ||
        oldProjectHeaderRegex.test(trimmedLine) ||
        dependencyLineRegex.test(trimmedLine))
    );
  }
}

export function parseResolveResult(resolveResult: string): ResolvedVersion[] {
  const resolvedVersions: ResolvedVersion[] = [];
  const lines = resolveResult.split('\n');

  let currentProjectId: string | undefined;

  for (const line of lines) {
    const trimmedLine = line.trim();

    // Skip empty lines and non-INFO lines
    if (!trimmedLine.startsWith('[INFO]')) {
      continue;
    }

    // Extract project ID from project header lines
    // Modern Maven format: [INFO] --------------------< groupId:artifactId >---------------------
    const projectMatch = trimmedLine.match(projectHeaderRegex);
    if (projectMatch) {
      currentProjectId = projectMatch[1].trim();
      continue;
    }

    // Older Maven format: look for resolve command with @ module-name
    // e.g., "--- maven-dependency-plugin:3.6.1:resolve (default-cli) @ module-web ---"
    const oldProjectMatch = trimmedLine.match(oldProjectHeaderRegex);
    if (oldProjectMatch) {
      // For older Maven, we only have the module name, not the full coordinates
      // We'll store this as a temporary identifier and resolve it later
      const moduleName = oldProjectMatch[1].trim();
      currentProjectId = moduleName; // Just use the module name for now
      continue;
    }

    // Skip the "The following files have been resolved:" line
    if (trimmedLine.includes('The following files have been resolved:')) {
      continue;
    }

    // Skip "none" lines
    if (trimmedLine.includes('none')) {
      continue;
    }

    // Parse dependency resolution lines - look for pattern: groupId:artifactId:type:version:scope
    const depMatch = trimmedLine.match(dependencyLineRegex);
    if (depMatch) {
      const depString = depMatch[1];
      const resolvedVersion = parseDependencyString(
        depString,
        currentProjectId,
      );
      if (resolvedVersion) {
        resolvedVersions.push(resolvedVersion);
      }
    }
  }

  return resolvedVersions;
}

/**
 * Parse a single dependency string from Maven resolve output
 *
 * Examples:
 * - "org.jboss.resteasy:resteasy-core:jar:7.0.0.Beta1:compile"
 * - "org.jboss.logging:jboss-logging:jar:3.6.1.Final:compile"
 * - "junit:junit:jar:4.13.2:test"
 */
function parseDependencyString(
  depString: string,
  projectId?: string,
): ResolvedVersion | null {
  const parts = depString.split(':');

  // Expected format: groupId:artifactId:type[:classifier]:version[:scope]
  if (parts.length < 4) {
    return null;
  }

  let groupId;
  let artifactId;
  let type;
  let classifier;
  let version;
  let scope;
  if (parts.length >= 6) {
    [groupId, artifactId, type, classifier, version, scope] = parts;
  } else {
    [groupId, artifactId, type, version, scope] = parts;
  }

  // Skip if any required parts are missing
  if (!groupId || !artifactId || !type || !version) {
    return null;
  }

  return {
    groupId,
    artifactId,
    version,
    type,
    classifier: classifier || undefined,
    scope: scope || undefined,
    projectId,
  };
}
