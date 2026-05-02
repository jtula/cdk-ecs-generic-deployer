import * as cdk from "aws-cdk-lib";
import { DeploymentConfig } from "../../lib/deployment-config";

export const testConfig: DeploymentConfig = {
  stackName: "test-stack",
  vpcName: "test-vpc",
  clusterName: "test-cluster",
  certificateArn: "arn:aws:acm:us-east-1:123456789012:certificate/test-cert",
  tags: { env: "test" },
  autoScaling: {
    instanceType: "t3.small",
    desiredCapacity: 1,
    minCapacity: 1,
    maxCapacity: 2,
  },
  services: [
    {
      id: "api",
      serviceName: "api-service",
      imageUri: "123456789012.dkr.ecr.us-east-1.amazonaws.com/api:latest",
      containerPorts: [8080],
      memoryLimitMiB: 512,
    },
  ],
};

export function createTestApp(): cdk.App {
  return new cdk.App({
    context: {
      "aws:cdk:enableDiffNoFail": true,
      "availability-zones:account=123456789012:region=us-east-1": [
        "us-east-1a",
        "us-east-1b",
      ],
      "vpc-provider:account=123456789012:region=us-east-1:filter.vpc-name=test-vpc:returnAsymmetricSubnets=true:returnVpnGateways=false":
        {
          vpcId: "vpc-12345",
          vpcCidrBlock: "10.0.0.0/16",
          availabilityZones: [],
          subnetGroups: [
            {
              name: "Private",
              type: "Private",
              subnets: [
                {
                  subnetId: "subnet-1",
                  cidr: "10.0.1.0/24",
                  availabilityZone: "us-east-1a",
                  routeTableId: "rtb-1",
                },
              ],
            },
            {
              name: "Public",
              type: "Public",
              subnets: [
                {
                  subnetId: "subnet-2",
                  cidr: "10.0.2.0/24",
                  availabilityZone: "us-east-1a",
                  routeTableId: "rtb-2",
                },
              ],
            },
          ],
        },
    },
  });
}
