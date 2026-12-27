import { demoToken, loadDemoData } from './demo-data.ts';

// Production never has this variable, so a real database never gets the fictional company.
if (process.env.DEMO_DATA !== 'yes') throw new Error('Los datos ficticios solo se cargan en un entorno de prueba: define DEMO_DATA=yes.');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('Falta DATABASE_URL.');

await loadDemoData(url);
console.log(`Datos ficticios listos. Cotización de ejemplo: /cotizacion/${demoToken}`);
