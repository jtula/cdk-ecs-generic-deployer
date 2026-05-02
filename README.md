# Generic ECS CDK Deployer

> Infraestructura CDK (TypeScript) para desplegar servicios ECS EC2 de forma **genérica, parametrizable y segura**.

## Estructura del proyecto

- `bin/deploy.ts`: Entrypoint principal. Carga la configuración del entorno y despliega el stack base.
- `lib/deployment-config.ts`: Contrato tipado, validación y carga de configuración desde el contexto de CDK (`cdk.json`).
- `lib/applytags.ts`: Aspect para aplicar tags globales a todos los recursos del stack.
- `lib/ecs/dl-ecs-stack.ts`: Stack base (VPC, cluster ECS, AutoScalingGroup, ALB, listeners HTTPS, integración de servicios parametrizados).
- `lib/ecs/services/ec2-alb-service.ts`: Construct reusable para desplegar servicios ECS EC2 detrás de un ALB, soportando EFS, DNS, listeners, secrets, parámetros SSM, etc.

## Configuración por entorno

La configuración se define en `cdk.json` bajo el bloque `context`:

- `context.environment`: entorno activo (`dev`, `qa`, `prod`, etc.).
- `context.environments.<env>`: datos de infraestructura y servicios para cada entorno.

**Ejemplo de cambio de entorno:**

```bash
cdk synth -c environment=prod
```

**Notas importantes:**

- Es obligatorio definir todos los entornos bajo `context.environments`.
- La validación de la configuración es estricta y falla si faltan campos requeridos.

## Seguridad y buenas prácticas

- No se permiten credenciales en código.
- Solo tráfico ALB → ECS capacity para puertos de aplicación (regla explícita en el stack).
- EFS cifrado y con transit encryption habilitado por defecto.
- TLS obligatorio en el listener HTTPS (certificado externo por ARN, configurable por entorno).
- Tags globales aplicados a todos los recursos vía Aspect (`ApplyTags`).

## Pruebas

- Pruebas unitarias con Jest y CDK assertions (`test/`).
- Ejemplo de test: validación de políticas IAM, recursos generados y configuración de servicios.

## Comandos útiles

- `npm run build` — Compila TypeScript.
- `npm run watch` — Observa cambios y recompila.
- `npm run test` — Ejecuta pruebas unitarias.
- `npm run cdk` — Acceso directo a la CLI de CDK (`npx cdk ...`).
- `cdk synth` — Genera CloudFormation a partir del código.
- `cdk diff` — Compara cambios contra el estado desplegado.
- `cdk deploy -c environment=<env>` — Despliega el entorno elegido.

## Requisitos previos

- Node.js >= 18
- AWS CLI configurado
- Permisos para usar los recursos definidos (VPC existente, ACM, etc.)

---

Este proyecto sigue buenas prácticas de infraestructura como código, validación estricta y separación de entornos. Para dudas o mejoras, revisa los tests y el código fuente.
