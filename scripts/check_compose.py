"""
YAML & Secret Safety Validator for Docker Compose files.
Parses docker-compose*.yml with PyYAML, verifies every service's environment
contains only plain strings / scalar mappings (no merged values), checks
required keys, and rejects hardcoded secret literals.
"""
import os
import re
import sys
import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COMPOSE_FILES = ["docker-compose.yml", "docker-compose.prod.yml", "docker-compose.https.yml"]

SECRET_PATTERNS = [
    re.compile(r"sk-[A-Za-z0-9]{20,}"),
    re.compile(r"AKIA[0-9A-Z]{16}"),
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
]
REQUIRED_INTERP_RE = re.compile(r"\$\{[^}]*:\?[^}]*\}")
INTERP_RE = re.compile(r"\$\{([A-Za-z0-9_]+):-([^}]*)\}")


def simulate_interpolation(raw_text: str, env: dict | None = None) -> str:
    """Simulate Docker Compose ${VAR:-default} expansion with empty/unset profile vars."""
    env = env or {}
    def _repl(m):
        var, default = m.group(1), m.group(2)
        val = env.get(var, "")
        return val if val else default
    # Run twice to resolve nested ${VAR:-...${INNER:-...}}
    out = raw_text
    for _ in range(2):
        out = INTERP_RE.sub(_repl, out)
    return out


class ComposeLoader(yaml.SafeLoader):
    pass


def _reset_constructor(loader, node):
    if isinstance(node, yaml.SequenceNode):
        return loader.construct_sequence(node)
    if isinstance(node, yaml.MappingNode):
        return loader.construct_mapping(node)
    return loader.construct_scalar(node)


ComposeLoader.add_constructor("!reset", _reset_constructor)


def validate_file(rel_path: str) -> list[str]:
    errors: list[str] = []
    full = os.path.join(ROOT, rel_path)
    if not os.path.exists(full):
        return [f"{rel_path}: file missing"]

    raw_text = open(full, "r", encoding="utf-8").read()
    for pat in SECRET_PATTERNS:
        if pat.search(raw_text):
            errors.append(f"{rel_path}: hardcoded secret literal matched {pat.pattern}")

    req_match = REQUIRED_INTERP_RE.search(raw_text)
    if req_match:
        errors.append(f"{rel_path}: forbidden required interpolation '{req_match.group(0)}' (breaks inactive profiles)")

    simulated_text = simulate_interpolation(raw_text, env={})
    try:
        data = yaml.load(raw_text, Loader=ComposeLoader)
        sim_data = yaml.load(simulated_text, Loader=ComposeLoader)
    except yaml.YAMLError as exc:
        return [f"{rel_path}: YAML parse error: {exc}"]

    if not isinstance(sim_data, dict) or "services" not in sim_data:
        errors.append(f"{rel_path}: simulated interpolation with empty profile vars failed")

    if not isinstance(data, dict) or "services" not in data or not isinstance(data["services"], dict):
        return [f"{rel_path}: missing top-level 'services' mapping"]

    for svc_name, svc in data["services"].items():
        if not isinstance(svc, dict):
            errors.append(f"{rel_path}: service '{svc_name}' must be a mapping")
            continue
        env = svc.get("environment")
        if env is None:
            continue
        if isinstance(env, list):
            for idx, item in enumerate(env):
                if not isinstance(item, str):
                    errors.append(f"{rel_path}: {svc_name}.environment[{idx}] must be string, got {type(item).__name__}")
                elif item.count("=") > 1 and "${" not in item:
                    errors.append(f"{rel_path}: {svc_name}.environment[{idx}] looks like merged env vars: {item!r}")
                elif re.search(r"\s-[A-Za-z0-9_]+=", item):
                    errors.append(f"{rel_path}: {svc_name}.environment[{idx}] has merged '-VAR=' token: {item!r}")
        elif isinstance(env, dict):
            for k, v in env.items():
                if not isinstance(k, str) or isinstance(v, (dict, list)):
                    errors.append(f"{rel_path}: {svc_name}.environment[{k!r}] must be scalar")
                elif isinstance(v, str) and re.search(r"\s+[A-Z0-9_]+=", v):
                    errors.append(f"{rel_path}: {svc_name}.environment[{k!r}] has merged env assignment: {v!r}")
        else:
            errors.append(f"{rel_path}: {svc_name}.environment must be list or mapping, got {type(env).__name__}")

    if rel_path == "docker-compose.yml":
        for req in ("postgres", "redis", "backend", "worker", "frontend"):
            if req not in data["services"]:
                errors.append(f"{rel_path}: missing required service '{req}'")
        backend_env = data["services"].get("backend", {}).get("environment", [])
        if not any(isinstance(e, str) and e.startswith("PRIVATE_DOCS_TO_LLM=") for e in backend_env):
            errors.append(f"{rel_path}: backend.environment missing PRIVATE_DOCS_TO_LLM")
    elif rel_path == "docker-compose.prod.yml":
        for req in ("caddy", "minio", "minio-init", "backup", "frontend", "backend", "worker"):
            if req not in data["services"]:
                errors.append(f"{rel_path}: missing required service '{req}'")

    return errors


def main():
    all_errors: list[str] = []
    for rel in COMPOSE_FILES:
        errs = validate_file(rel)
        if errs:
            all_errors.extend(errs)
        else:
            print(f"COMPOSE CHECK PASSED: {rel}")
    if all_errors:
        print("COMPOSE CHECK FAILED:")
        for e in all_errors:
            print(f"  - {e}")
        sys.exit(1)


if __name__ == "__main__":
    main()
