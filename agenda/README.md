# Agenda do flat

Serviço que lê o calendário do Airbnb e entrega ao site só as noites ocupadas.

## Colocar no ar (Cloudflare)

1. Workers & Pages > Create application > GitHub > `locacaocaldas`.
2. Nome do projeto: `locacaocaldas-agenda`. Root directory: `agenda`. Build command: vazio.
3. Save and Deploy.
4. No projeto: Settings > Variables and Secrets > Add. Tipo **Secret**, nome `AIRBNB_ICAL`, valor: o link do calendário do Airbnb.

O link do calendário é secreto. Nunca coloque o link neste repositório.

## Testar

`npm install && npm test`
