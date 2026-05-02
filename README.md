# Generic ECS CDK Deployer

> CDK infrastructure (TypeScript) to deploy ECS EC2 services in a **generic, parameterizable, and secure** way.

## Project Structure

- `bin/deploy.ts`: Main entrypoint. Loads environment configuration and deploys the base stack.
- `lib/deployment-config.ts`: Typed contract, validation, and configuration loading from CDK context (`cdk.json`).
- `lib/applytags.ts`: Aspect to apply global tags to all stack resources.
- `lib/ecs/dl-ecs-stack.ts`: Base stack (VPC, ECS cluster, AutoScalingGroup, ALB, HTTPS listeners, integration of parameterized services).
- `lib/ecs/services/ec2-alb-service.ts`: Reusable construct to deploy ECS EC2 services behind an ALB, supporting EFS, DNS, listeners, secrets, SSM parameters, etc.

## Environment Configuration

Configuration is defined in `cdk.json` under the `context` block:

- `context.environment`: active environment (`dev`, `qa`, `prod`, etc.).
- `context.environments.<env>`: infrastructure and service data for each environment.

**Example: switching environment**

```bash
cdk synth -c environment=prod
```

**Important notes:**

- All environments must be defined under `context.environments`.
- Configuration validation is strict and will fail if required fields are missing.

## Security and Best Practices

- No credentials allowed in code.
- Only ALB → ECS capacity traffic is allowed for application ports (explicit rule in the stack).
- EFS is encrypted and transit encryption is enabled by default.
- TLS is mandatory on the HTTPS listener (external certificate by ARN, configurable per environment).
- Global tags are applied to all resources via the `ApplyTags` Aspect.

## Testing

- Unit tests with Jest and CDK assertions (`test/`).
- Example tests: IAM policy validation, generated resources, and service configuration.

## Useful Commands

- `npm run build` — Compiles TypeScript.
- `npm run watch` — Watches for changes and recompiles.
- `npm run test` — Runs unit tests.
- `npm run cdk` — Shortcut to the CDK CLI (`npx cdk ...`).
- `cdk synth` — Generates CloudFormation from code.
- `cdk diff` — Compares changes against the deployed state.
- `cdk deploy -c environment=<env>` — Deploys the selected environment.

## Prerequisites

- Node.js >= 18
- AWS CLI configured
- Permissions to use the defined resources (existing VPC, ACM, etc.)

---

This project follows infrastructure-as-code best practices, strict validation, and environment separation. For questions or improvements, check the tests and source code.
