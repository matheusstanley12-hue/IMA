# Plataforma de Gestão Industrial — Proflux Tecnologia

Plataforma corporativa multiempresa para gestão de inspeções, engenharia de confiabilidade, manutenção, parque instalado, relatórios técnicos em PDF, operação de campo offline e inteligência comercial.

## Arquitetura do Monorepo

- `packages/shared` (`@proflux/shared`): Enums de domínio, schemas Zod, matriz de permissões RBAC, classificação de desgaste e cálculo de vida útil (separando dias corridos de horas reais de operação).
- `apps/api` (`@proflux/api`): API REST em Fastify + TypeScript + Drizzle ORM + PostgreSQL (`pg` em produção via `DATABASE_URL` ou PostgreSQL embarcado `@electric-sql/pglite` em desenvolvimento local), documentação Swagger/OpenAPI em `/docs`, importação Excel (`xlsx`) e geração de relatórios PDF (`pdfkit`).
- `apps/web` (`@proflux/web`): Sistema Web Administrativo (`/app`), Portal Exclusivo do Cliente (`/portal`) e Aplicativo Web de Campo Offline (`/campo`) em Next.js 15 + TypeScript + Tailwind CSS + Recharts.
- `apps/mobile` (`@proflux/mobile`): Aplicativo móvel React Native + Expo + `expo-sqlite` com banco local persistente, fila de sincronização idempotente (`clientUuid`), geolocalização e sincronização automática ao recuperar conexão.

## Como Executar Localmente

1. **Instalar dependências**:
   ```bash
   npm install
   ```
2. **Iniciar API (porta 4000)**:
   ```bash
   npm run dev:api
   ```
   - Sem `DATABASE_URL`, a API utiliza PostgreSQL embarcado persistente em `apps/api/data/pglite`.
   - Com PostgreSQL externo (`docker compose up -d`), defina `DATABASE_URL` em `apps/api/.env`.
   - Documentação OpenAPI/Swagger: `http://localhost:4000/docs`
3. **Iniciar Sistema Web, Portal do Cliente e Campo Offline (porta 3000)**:
   ```bash
   npm run dev:web
   ```
4. **Credenciais iniciais de bootstrap (administrador)**:
   - E-mail: `admin@proflux.com.br`
   - Senha padrão: `Proflux@2026` (configurável via `DEFAULT_ADMIN_EMAIL` / `DEFAULT_ADMIN_PASSWORD`)
   - *Nenhum dado fictício de clientes, equipamentos ou vendas é inserido automaticamente.*

5. **Executar Aplicativo Móvel (Expo)**:
   ```bash
   cd apps/mobile
   npm install
   npx expo start
   ```

## Testes Automatizados e Build

```bash
npm run build
npm test
```

## Regras Críticas Implementadas

- **Isolamento Multiempresa**: Usuários `CLIENT` só acessam dados e relatórios `PUBLICADO` da própria empresa. Executantes (`INSPECTOR`) só acessam seus próprios registros e cadastros autorizados.
- **Integridade Hierárquica**: Validação estrita no frontend e no backend impedindo associação cruzada entre Cliente, Unidade, Área, Subárea, TAG e Equipamento.
- **Ciclo de Vida de Lâminas**: Ao registrar substituição de lâmina, o ciclo anterior é encerrado preservando histórico completo e um novo ciclo é aberto automaticamente. Dias corridos e horas reais de funcionamento são apurados separadamente.
- **Separação Comercial vs Campo**: Vendas efetivas (`commercial_sales`), remessas de fornecimento (`supply_shipments`) e parque instalado/substituições em campo são mantidos em entidades distintas.
- **Parâmetros de Alerta (Sujeitos à Homologação)**: Inicialmente configurados como **condição remanescente útil da lâmina** (`Verde >= 60%`, `Amarelo >= 40% e < 60%`, `Vermelho < 40%`), 60 dias sem relatório e escalonamento em 90 dias, todos editáveis em `/app/alertas`.
