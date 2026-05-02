#!/usr/bin/env node
import "source-map-support/register";
import * as cdk from "aws-cdk-lib";
import {Aspects} from "aws-cdk-lib";
import {ApplyTags} from "../lib/applytags";
import {DlEcsStack} from "../lib/ecs/dl-ecs-stack";
import {loadDeploymentConfig} from "../lib/deployment-config";

const app = new cdk.App();
const config = loadDeploymentConfig(app);

new DlEcsStack(app, config.stackName, {
    config,
    env: {
        account: process.env.CDK_DEFAULT_ACCOUNT,
        region: process.env.CDK_DEFAULT_REGION,
    },
});

Aspects.of(app).add(new ApplyTags(config.tags));
