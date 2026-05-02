import { Stack, StackProps } from "aws-cdk-lib";
import { Construct } from "constructs";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as autoscaling from "aws-cdk-lib/aws-autoscaling";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as elbv2 from "aws-cdk-lib/aws-elasticloadbalancingv2";
import * as certmgr from "aws-cdk-lib/aws-certificatemanager";
import { ListenerAction } from "aws-cdk-lib/aws-elasticloadbalancingv2";
import {
  DeploymentConfig,
  Ec2ServiceConfig,
  parseMachineImageParam,
  parseSubnetType,
} from "../deployment-config";
import { Ec2AlbService } from "./services/ec2-alb-service";

export interface DlEcsStackProps extends StackProps {
  config: DeploymentConfig;
}

export class DlEcsStack extends Stack {
  constructor(scope: Construct, id: string, props: DlEcsStackProps) {
    super(scope, id, props);

    const { config } = props;

    const vpc = ec2.Vpc.fromLookup(this, "ExistingVpc", {
      vpcName: config.vpcName,
      isDefault: false,
    });

    const capacitySecurityGroup = new ec2.SecurityGroup(
      this,
      "EcsCapacitySecurityGroup",
      {
        vpc,
        description: "Security group for ECS EC2 capacity",
        allowAllOutbound: false,
      },
    );

    capacitySecurityGroup.addEgressRule(
      ec2.Peer.anyIpv4(),
      ec2.Port.tcp(443),
      "Allow HTTPS to AWS APIs",
    );

    const cluster = new ecs.Cluster(this, "EcsCluster", {
      clusterName: config.clusterName,
      vpc,
    });

    const autoScalingGroup = new autoscaling.AutoScalingGroup(this, "EcsAsg", {
      vpc,
      instanceType: new ec2.InstanceType(config.autoScaling.instanceType),
      machineImage: ec2.MachineImage.fromSsmParameter(
        parseMachineImageParam(config.autoScaling.machineImageSsmParameter),
      ),
      desiredCapacity: config.autoScaling.desiredCapacity,
      minCapacity: config.autoScaling.minCapacity,
      maxCapacity: config.autoScaling.maxCapacity,
      keyName: config.autoScaling.keyName,
      securityGroup: capacitySecurityGroup,
      vpcSubnets: vpc.selectSubnets({
        subnetType: parseSubnetType(config.autoScaling.subnetType),
        availabilityZones: config.autoScaling.availabilityZones,
      }),
    });

    const capacityProvider = new ecs.AsgCapacityProvider(
      this,
      "AsgCapacityProvider",
      {
        autoScalingGroup,
        enableManagedScaling: true,
        enableManagedTerminationProtection: true,
      },
    );

    cluster.addAsgCapacityProvider(capacityProvider);

    const alb = new elbv2.ApplicationLoadBalancer(this, "SharedAlb", {
      vpc,
      internetFacing: true,
    });

    autoScalingGroup.connections.allowFrom(
      alb,
      ec2.Port.tcpRange(32768, 65535),
      "Allow incoming traffic from ALB",
    );

    alb.addListener("HttpListener", {
      port: 80,
      open: true,
      defaultAction: elbv2.ListenerAction.redirect({
        protocol: "HTTPS",
        port: "443",
        permanent: true,
      }),
    });

    const certificate = certmgr.Certificate.fromCertificateArn(
      this,
      "StackCertificate",
      config.certificateArn,
    );

    const listenerHttps = alb.addListener("HttpsListener", {
      port: 443,
      open: true,
      certificates: [certificate],
      defaultAction: ListenerAction.fixedResponse(404, {
        messageBody: "Host not configured",
      }),
      sslPolicy: elbv2.SslPolicy.RECOMMENDED_TLS,
    });

    config.services.forEach((serviceConfig: Ec2ServiceConfig) => {
      new Ec2AlbService(this, `${serviceConfig.id}Service`, {
        vpc,
        cluster,
        alb,
        listenerHttps,
        capacitySecurityGroup,
        config: serviceConfig,
      });
    });
  }
}
