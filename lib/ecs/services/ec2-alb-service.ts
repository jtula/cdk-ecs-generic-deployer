import { Stack } from "aws-cdk-lib";
import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as iam from "aws-cdk-lib/aws-iam";
import * as elbv2 from "aws-cdk-lib/aws-elasticloadbalancingv2";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as route53Targets from "aws-cdk-lib/aws-route53-targets";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as ssm from "aws-cdk-lib/aws-ssm";
import * as efs from "aws-cdk-lib/aws-efs";
import { Ec2ServiceConfig } from "../../deployment-config";

export interface Ec2AlbServiceProps {
  vpc: ec2.IVpc;
  cluster: ecs.Cluster;
  alb: elbv2.ApplicationLoadBalancer;
  listenerHttps: elbv2.ApplicationListener;
  capacitySecurityGroup: ec2.ISecurityGroup;
  config: Ec2ServiceConfig;
}

export class Ec2AlbService extends Construct {
  constructor(scope: Construct, id: string, props: Ec2AlbServiceProps) {
    super(scope, id);

    const config = props.config;
    const { region, account } = Stack.of(this);

    const ecrAuthPolicy = new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      resources: ["*"],
      actions: ["ecr:GetAuthorizationToken"],
    });

    const ecrAndLogsPolicy = new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      resources: [
        `arn:aws:ecr:${region}:${account}:repository/*`,
        `arn:aws:logs:${region}:${account}:log-group:/ecs/*`,
        `arn:aws:logs:${region}:${account}:log-group:/ecs/*:log-stream:*`,
      ],
      actions: [
        "ecr:BatchCheckLayerAvailability",
        "ecr:GetDownloadUrlForLayer",
        "ecr:BatchGetImage",
        "logs:CreateLogStream",
        "logs:PutLogEvents",
      ],
    });

    const taskDefinition = new ecs.Ec2TaskDefinition(
      this,
      `${config.id}TaskDefinition`,
      {
        networkMode: ecs.NetworkMode.BRIDGE,
      },
    );

    taskDefinition.addToExecutionRolePolicy(ecrAuthPolicy);
    taskDefinition.addToExecutionRolePolicy(ecrAndLogsPolicy);

    const containerSecrets: Record<string, ecs.Secret> = {};

    Object.entries(config.secretEnvironment ?? {}).forEach(
      ([envName, secretConfig]) => {
        const secret = secretsmanager.Secret.fromSecretCompleteArn(
          this,
          `${config.id}${envName}Secret`,
          secretConfig.secretArn,
        );
        containerSecrets[envName] = secretConfig.field
          ? ecs.Secret.fromSecretsManager(secret, secretConfig.field)
          : ecs.Secret.fromSecretsManager(secret);
      },
    );

    Object.entries(config.parameterEnvironment ?? {}).forEach(
      ([envName, parameterName]) => {
        const parameter = ssm.StringParameter.fromStringParameterName(
          this,
          `${config.id}${envName}Parameter`,
          parameterName,
        );
        containerSecrets[envName] = ecs.Secret.fromSsmParameter(parameter);
      },
    );

    const container = taskDefinition.addContainer(config.id, {
      image: ecs.ContainerImage.fromRegistry(config.imageUri),
      logging: ecs.LogDrivers.awsLogs({ streamPrefix: config.serviceName }),
      environment: config.environment ?? {},
      secrets: containerSecrets,
      memoryLimitMiB: config.memoryLimitMiB,
      memoryReservationMiB: config.memoryReservationMiB,
    });

    config.containerPorts.forEach((containerPort) => {
      container.addPortMappings({
        containerPort,
        hostPort: 0,
        protocol: ecs.Protocol.TCP,
      });
    });

    if (config.efs) {
      const efsSecurityGroup = new ec2.SecurityGroup(
        this,
        `${config.id}EfsSecurityGroup`,
        {
          vpc: props.vpc,
          description: `EFS security group for ${config.serviceName}`,
          allowAllOutbound: false,
        },
      );

      efsSecurityGroup.addIngressRule(
        props.capacitySecurityGroup,
        ec2.Port.tcp(2049),
        "Allow NFS from ECS capacity",
      );
      props.capacitySecurityGroup.addEgressRule(
        efsSecurityGroup,
        ec2.Port.tcp(2049),
        "Allow NFS to EFS",
      );

      const fileSystem = new efs.FileSystem(this, `${config.id}Efs`, {
        vpc: props.vpc,
        encrypted: true,
        securityGroup: efsSecurityGroup,
        removalPolicy: config.efs.removalPolicy ?? cdk.RemovalPolicy.RETAIN,
      });

      const accessPoint = fileSystem.addAccessPoint(
        `${config.id}EfsAccessPoint`,
        {
          path: config.efs.accessPointPath ?? "/",
        },
      );

      taskDefinition.addVolume({
        name: config.efs.volumeName,
        efsVolumeConfiguration: {
          fileSystemId: fileSystem.fileSystemId,
          transitEncryption: "ENABLED",
          authorizationConfig: {
            accessPointId: accessPoint.accessPointId,
          },
        },
      });

      container.addMountPoints({
        containerPath: config.efs.containerPath,
        sourceVolume: config.efs.volumeName,
        readOnly: false,
      });
    }

    const service = new ecs.Ec2Service(this, `${config.id}Service`, {
      cluster: props.cluster,
      serviceName: config.serviceName,
      taskDefinition,
      desiredCount: config.desiredCount ?? 1,
      minHealthyPercent: config.minHealthyPercent ?? 50,
      maxHealthyPercent: config.maxHealthyPercent ?? 200,
      enableExecuteCommand: config.enableExecuteCommand ?? false,
      circuitBreaker: { rollback: true },
      deploymentController: { type: ecs.DeploymentControllerType.ECS },
    });

    if (config.allowDbSecurityGroupName && config.allowDbPort) {
      const dbSecurityGroup = ec2.SecurityGroup.fromLookupByName(
        this,
        `${config.id}DbSecurityGroup`,
        config.allowDbSecurityGroupName,
        props.vpc,
      );
      dbSecurityGroup.connections.allowFrom(
        service,
        ec2.Port.tcp(config.allowDbPort),
      );
    }

    if (config.dns) {
      const zone = route53.HostedZone.fromLookup(this, `${config.id}Zone`, {
        domainName: config.dns.zoneDomain,
      });
      new route53.ARecord(this, `${config.id}AliasRecord`, {
        zone,
        recordName: config.dns.recordName,
        target: route53.RecordTarget.fromAlias(
          new route53Targets.LoadBalancerTarget(props.alb),
        ),
      });
    }

    if (config.listener && config.dns) {
      props.listenerHttps.addTargets(`${config.id}Target`, {
        port: config.listener.targetPort,
        targets: [
          service.loadBalancerTarget({
            containerName: container.containerName,
            containerPort: config.listener.targetPort,
          }),
        ],
        conditions: [
          elbv2.ListenerCondition.hostHeaders([config.dns.hostHeader]),
        ],
        healthCheck: { path: config.listener.healthCheckPath },
        priority: config.listener.priority,
        protocol: config.listener.protocol ?? elbv2.ApplicationProtocol.HTTP,
      });
    }
  }
}
