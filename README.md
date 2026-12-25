# multirepo-factory-poc-frontend

A React todo app (`client/`, Vite) behind a .NET YARP gateway (`src/Gateway/`). Normally started by
[multirepo-factory-poc-orchestrator](https://github.com/haapanen/multirepo-factory-poc-orchestrator).

The gateway always proxies `/api` to the API. The rest depends on where it runs:

- **Locally**, `DevServerUrl` is set and everything else goes to the Vite dev server, hot reload included.
- **In the container**, `DevServerUrl` is not set and the gateway serves the built app from `wwwroot`.

Lint, build and test everything with `./check`.
