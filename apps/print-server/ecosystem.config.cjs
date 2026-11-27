// PM2: `pm2 start ecosystem.config.cjs` desde esta carpeta. Ver README.md.
const path = require('node:path');

module.exports = {
  apps: [
    {
      name: 'bs-print',
      cwd: __dirname,
      script: 'dist/index.js',
      node_args: '--env-file=.env',
      autorestart: true,
      // Si se cae en loop (por ejemplo, un .env mal puesto), reintenta cada vez más espaciado.
      exp_backoff_restart_delay: 1000,
      watch: false,
      out_file: path.join(__dirname, 'logs', 'out.log'),
      error_file: path.join(__dirname, 'logs', 'error.log'),
      time: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      windowsHide: true,
      // En Windows PM2 no puede mandar SIGINT: manda el mensaje 'shutdown' y espera hasta 20 s
      // (un ticket puede tardar 15 s en confirmar con GS r 1).
      shutdown_with_message: true,
      kill_timeout: 20000,
    },
  ],
};
