// Configuração do multiplayer P2P (Trystero/WebRTC, sem backend).
export const MP_CONFIG = {
  // appId único do jogo: separa nossas salas das de outros apps nos relays públicos.
  appId: 'bxssdxrk/terra-morta-zumbi',
  // CDN fixada numa versão verificada (exporta joinRoom). Sem build, sem npm.
  trysteroUrl: 'https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm',
  maxUsers: 8,
  // Limites de segurança para mensagens recebidas de outros jogadores.
  maxMessageBytes: 65536,      // 64 KB por mensagem
  rateLimitPerSecond: 60,      // mensagens/s por jogador (acima disso, descarta)
  rateLimitBurst: 120,
  // STUN público padrão do WebRTC é usado pela lib; TURN gratuito confiável
  // praticamente não existe — ver limitações no README.
};
