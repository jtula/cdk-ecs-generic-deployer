import * as cdk from "aws-cdk-lib";
import { Template, Match } from "aws-cdk-lib/assertions";
import { DlEcsStack } from "../lib/ecs/dl-ecs-stack";
import { createTestApp, testConfig } from "./helpers/test-config";

let template: Template;

beforeAll(() => {
  const app = createTestApp();
  const stack = new DlEcsStack(app, "TestStack", {
    config: testConfig,
    env: { account: "123456789012", region: "us-east-1" },
  });
  template = Template.fromStack(stack);
});

describe("IAM — execution role policy (T1)", () => {
  it("scopes ECR image pull actions to a specific repository ARN pattern (not *)", () => {
    template.hasResourceProperties("AWS::IAM::Policy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(["ecr:BatchGetImage"]),
            Resource: Match.arrayWith([
              Match.stringLikeRegexp(
                "arn:aws:ecr:us-east-1:123456789012:repository/\\*",
              ),
            ]),
          }),
        ]),
      },
    });
  });

  it("scopes CloudWatch Logs actions to /ecs/* log groups (not *)", () => {
    template.hasResourceProperties("AWS::IAM::Policy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(["logs:CreateLogStream"]),
            Resource: Match.arrayWith([
              Match.stringLikeRegexp(
                "arn:aws:logs:us-east-1:123456789012:log-group:/ecs/\\*",
              ),
            ]),
          }),
        ]),
      },
    });
  });

  it("our task execution policy statements do not use resources: * for image pull or log actions", () => {
    const restrictedActions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:GetDownloadUrlForLayer",
      "ecr:BatchGetImage",
      "logs:CreateLogStream",
      "logs:PutLogEvents",
    ];
    const policies = template.findResources("AWS::IAM::Policy");

    for (const policy of Object.values(policies)) {
      const statements: Array<{
        Action: string | string[];
        Resource: string | string[];
      }> = policy.Properties?.PolicyDocument?.Statement ?? [];

      for (const stmt of statements) {
        const actions = Array.isArray(stmt.Action)
          ? stmt.Action
          : [stmt.Action];
        const resources = Array.isArray(stmt.Resource)
          ? stmt.Resource
          : [String(stmt.Resource)];
        const touchesRestricted = restrictedActions.some((a) =>
          actions.includes(a),
        );

        if (touchesRestricted) {
          // Statements that ONLY contain our restricted actions (no mixed CDK/AWS actions)
          // must never use resources: *
          const otherActions = actions.filter(
            (a) =>
              !restrictedActions.includes(a) &&
              a !== "ecr:GetAuthorizationToken",
          );
          if (otherActions.length === 0) {
            expect(resources).not.toContain("*");
          }
        }
      }
    }
  });
});

describe("Security groups — outbound rules (T2)", () => {
  it("capacity security group does NOT have an allow-all egress rule", () => {
    const sgs = template.findResources("AWS::EC2::SecurityGroup", {
      Properties: Match.objectLike({
        GroupDescription: "Security group for ECS EC2 capacity",
      }),
    });
    for (const sg of Object.values(sgs)) {
      const egress: Array<{ IpProtocol: string; CidrIp?: string }> =
        sg.Properties?.SecurityGroupEgress ?? [];
      const hasAllOpen = egress.some(
        (rule) => rule.IpProtocol === "-1" && rule.CidrIp === "0.0.0.0/0",
      );
      expect(hasAllOpen).toBe(false);
    }
  });
});

describe("ECS service — deployment safety (T3, T5, T7)", () => {
  it("enableExecuteCommand is false when not explicitly set (T3)", () => {
    template.hasResourceProperties("AWS::ECS::Service", {
      EnableExecuteCommand: false,
    });
  });

  it("circuit breaker is enabled with rollback (T5)", () => {
    template.hasResourceProperties("AWS::ECS::Service", {
      DeploymentConfiguration: Match.objectLike({
        DeploymentCircuitBreaker: {
          Enable: true,
          Rollback: true,
        },
      }),
    });
  });

  it("minHealthyPercent defaults to 50 instead of the blocking 100 (T7)", () => {
    template.hasResourceProperties("AWS::ECS::Service", {
      DeploymentConfiguration: Match.objectLike({
        MinimumHealthyPercent: 50,
      }),
    });
  });
});
