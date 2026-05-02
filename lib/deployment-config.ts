import * as cdk from "aws-cdk-lib";
import { ApplicationProtocol } from "aws-cdk-lib/aws-elasticloadbalancingv2";
import { SubnetType } from "aws-cdk-lib/aws-ec2";

export interface SecretEnvConfig {
  secretArn: string;
  field?: string;
}

export interface ServiceDnsConfig {
  zoneDomain: string;
  recordName: string;
  hostHeader: string;
}

export interface ServiceEfsConfig {
  volumeName: string;
  containerPath: string;
  accessPointPath?: string;
  removalPolicy?: cdk.RemovalPolicy;
}

export interface ServiceListenerConfig {
  priority: number;
  targetPort: number;
  healthCheckPath: string;
  protocol?: ApplicationProtocol;
}

export interface Ec2ServiceConfig {
  id: string;
  serviceName: string;
  imageUri: string;
  desiredCount?: number;
  memoryLimitMiB?: number;
  memoryReservationMiB?: number;
  containerPorts: number[];
  environment?: Record<string, string>;
  secretEnvironment?: Record<string, SecretEnvConfig>;
  parameterEnvironment?: Record<string, string>;
  dns?: ServiceDnsConfig;
  listener?: ServiceListenerConfig;
  efs?: ServiceEfsConfig;
  allowDbSecurityGroupName?: string;
  allowDbPort?: number;
  enableExecuteCommand?: boolean;
  minHealthyPercent?: number;
  maxHealthyPercent?: number;
}

export interface DeploymentConfig {
  stackName: string;
  vpcName: string;
  clusterName: string;
  certificateArn: string;
  tags: Record<string, string>;
  autoScaling: {
    instanceType: string;
    desiredCapacity: number;
    minCapacity: number;
    maxCapacity: number;
    keyName?: string;
    subnetType?: SubnetType;
    availabilityZones?: string[];
    machineImageSsmParameter?: string;
  };
  services: Ec2ServiceConfig[];
}

function requiredString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Missing required string at deploymentConfig.${path}`);
  }

  return value;
}

function requiredNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    throw new Error(`Missing required number at deploymentConfig.${path}`);
  }

  return value;
}

export function parseSubnetType(value?: SubnetType): SubnetType {
  return value ?? SubnetType.PRIVATE_WITH_EGRESS;
}

export function parseMachineImageParam(value?: string): string {
  return (
    value ??
    "/aws/service/ecs/optimized-ami/amazon-linux-2/recommended/image_id"
  );
}

export function validateConfig(config: unknown): DeploymentConfig {
  const cfg = config as Partial<DeploymentConfig>;

  if (!cfg || typeof cfg !== "object") {
    throw new Error("Context key environments.<env> must be an object");
  }

  return {
    stackName: requiredString(cfg.stackName, "stackName"),
    vpcName: requiredString(cfg.vpcName, "vpcName"),
    clusterName: requiredString(cfg.clusterName, "clusterName"),
    certificateArn: requiredString(cfg.certificateArn, "certificateArn"),
    tags: cfg.tags ?? {},
    autoScaling: {
      instanceType: requiredString(
        cfg.autoScaling?.instanceType,
        "autoScaling.instanceType",
      ),
      desiredCapacity: requiredNumber(
        cfg.autoScaling?.desiredCapacity,
        "autoScaling.desiredCapacity",
      ),
      minCapacity: requiredNumber(
        cfg.autoScaling?.minCapacity,
        "autoScaling.minCapacity",
      ),
      maxCapacity: requiredNumber(
        cfg.autoScaling?.maxCapacity,
        "autoScaling.maxCapacity",
      ),
      keyName: cfg.autoScaling?.keyName,
      subnetType: cfg.autoScaling?.subnetType,
      availabilityZones: cfg.autoScaling?.availabilityZones,
      machineImageSsmParameter: cfg.autoScaling?.machineImageSsmParameter,
    },
    services: cfg.services ?? [],
  };
}

export function loadDeploymentConfig(app: cdk.App): DeploymentConfig {
  const environmentName = app.node.tryGetContext("environment") ?? "dev";
  const allConfigs = app.node.tryGetContext("environments") as
    | Record<string, DeploymentConfig>
    | undefined;

  if (!allConfigs) {
    throw new Error('Missing context key "environments" in cdk.json');
  }

  const selectedConfig = allConfigs[environmentName];

  if (!selectedConfig) {
    throw new Error(
      `Missing configuration for environment \"${environmentName}\"`,
    );
  }

  return validateConfig(selectedConfig);
}
