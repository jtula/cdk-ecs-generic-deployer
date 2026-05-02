import * as cdk from "aws-cdk-lib";
import { Template, Match } from "aws-cdk-lib/assertions";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as elbv2 from "aws-cdk-lib/aws-elasticloadbalancingv2";
import { Ec2AlbService } from "../lib/ecs/services/ec2-alb-service";
import { Ec2ServiceConfig } from "../lib/deployment-config";

function buildStack(serviceConfig: Partial<Ec2ServiceConfig> = {}): Template {
  const app = new cdk.App();
  const stack = new cdk.Stack(app, "TestStack", {
    env: { account: "123456789012", region: "us-east-1" },
  });

  const vpc = ec2.Vpc.fromVpcAttributes(stack, "Vpc", {
    vpcId: "vpc-12345",
    availabilityZones: ["us-east-1a"],
    privateSubnetIds: ["subnet-1"],
    publicSubnetIds: ["subnet-2"],
  });

  const cluster = new ecs.Cluster(stack, "Cluster", { vpc });
  cluster.addCapacity("TestCapacity", {
    instanceType: new ec2.InstanceType("t3.small"),
  });

  const alb = new elbv2.ApplicationLoadBalancer(stack, "Alb", {
    vpc,
    internetFacing: true,
  });

  const listenerHttps = alb.addListener("Https", {
    port: 443,
    certificates: [
      { certificateArn: "arn:aws:acm:us-east-1:123456789012:certificate/test" },
    ],
    defaultAction: elbv2.ListenerAction.fixedResponse(404),
  });

  const capacitySecurityGroup = new ec2.SecurityGroup(stack, "CapacitySg", {
    vpc,
    allowAllOutbound: false,
  });

  const config: Ec2ServiceConfig = {
    id: "api",
    serviceName: "api-service",
    imageUri: "123456789012.dkr.ecr.us-east-1.amazonaws.com/api:latest",
    containerPorts: [8080],
    memoryLimitMiB: 512,
    ...serviceConfig,
  };

  new Ec2AlbService(stack, "Service", {
    vpc,
    cluster,
    alb,
    listenerHttps,
    capacitySecurityGroup,
    config,
  });

  return Template.fromStack(stack);
}

describe("Ec2AlbService", () => {
  describe("EFS removal policy (T6)", () => {
    it("retains EFS filesystem on stack destroy by default", () => {
      const template = buildStack({
        efs: { volumeName: "data", containerPath: "/data" },
      });

      template.hasResource("AWS::EFS::FileSystem", {
        DeletionPolicy: "Retain",
      });
    });

    it("respects explicit removalPolicy DESTROY when set", () => {
      const template = buildStack({
        efs: {
          volumeName: "data",
          containerPath: "/data",
          removalPolicy: cdk.RemovalPolicy.DESTROY,
        },
      });

      template.hasResource("AWS::EFS::FileSystem", {
        DeletionPolicy: "Delete",
      });
    });
  });

  describe("EFS security group (T2)", () => {
    it("EFS security group does NOT have allow-all egress", () => {
      const template = buildStack({
        efs: { volumeName: "data", containerPath: "/data" },
      });

      const sgs = template.findResources("AWS::EC2::SecurityGroup");
      const efsSg = Object.values(sgs).find((sg) =>
        (sg.Properties?.GroupDescription as string)?.includes(
          "EFS security group",
        ),
      );

      expect(efsSg).toBeDefined();
      const egress: Array<{ IpProtocol: string }> =
        efsSg?.Properties?.SecurityGroupEgress ?? [];
      const hasAllOpen = egress.some((rule) => rule.IpProtocol === "-1");
      expect(hasAllOpen).toBe(false);
    });
  });

  describe("image source (T4)", () => {
    it("uses fromRegistry instead of a local asset build", () => {
      const template = buildStack();
      // fromRegistry produces a ContainerDefinition with Image set to the URI string directly
      template.hasResourceProperties("AWS::ECS::TaskDefinition", {
        ContainerDefinitions: Match.arrayWith([
          Match.objectLike({
            Image: "123456789012.dkr.ecr.us-east-1.amazonaws.com/api:latest",
          }),
        ]),
      });
    });
  });
});
