# Project implementation rules

- Keep the feature-based React application. This is the standalone supreme-app repository; supreme-api is a separate repository.
- Follow README.md: DRY, KISS, YAGNI and SOLID through small functions, composition and narrow gateway interfaces.
- Reuse current fields, permissions, typed API transport and transactional audit workflows before adding infrastructure.
- Do not introduce a generic CRUD engine, base repositories, microservices or product variants without a concrete requirement.
- Use only concise top-of-file implementation comments when they explain responsibility, complex workflows or constraints. Do not add inline comments or comments before individual functions.
- Do not edit applied migrations; add a new migration for schema changes.
- Regenerate API types through npm run contract:generate after contract changes.
- Keep demo data visibly labelled and repeatable. Seed catalogue data only in development; preserve existing records and credentials.
- Verify changes with focused checks and distinguish local tests from live database/application verification.
