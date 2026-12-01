# Web

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.3.0.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.

## Running with the API

```bash
# terminal 1 — API (SQLite file in App_Data/), http://localhost:5073
cd ../api/Lumen.Api && dotnet run
# terminal 2 — web, http://localhost:4200
npm start
```

The web app talks to `http://localhost:5073` by default (CORS allows `http://localhost:4200`). To point at another API, set
`window.__LUMEN_API__ = 'https://api.example.com'` in `src/index.html` before the app script, and add that web origin to
`Cors:Origins` on the API. Sign up on the login screen (tick "Nạp dữ liệu mẫu" to start with demo data).

## Database: SQL Server

`api/Lumen.Api/appsettings.Development.json` uses SQL Server (`Server=localhost;Database=LumenFinance;Trusted_Connection=True`).
The database and tables are created automatically on first run (`Database:AutoCreate`). To go back to SQLite, set
`"Database": { "Provider": "Sqlite" }` and `"ConnectionStrings": { "Default": "Data Source=App_Data/lumen.db" }`.
