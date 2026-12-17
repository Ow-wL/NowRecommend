// The operator's notice of a change (2026-12-18): the terms (7. 서비스의 변경과 중단) promise that a change for the worse
// is told on the service's screens 30 days before it, so this is shown on the home screen, the login page and the data
// settings, and in full at #/notice. Only where the server runs: a build without one has nothing of this to lose.
export type Notice = { title: string; posted: string; banner: string; short: string; blocks: (string | string[])[]; closing: string[] };

export const NOTICE: Notice = {
  title: '지금추천 일부 기능 일시 중단 안내 (2027년 1월 18일부터)',
  posted: '2026년 12월 18일',
  banner: '1월 18일부터 로그인·동기화·AI 추천을 잠시 쉬어요. 계정 데이터는 보관해요.',
  short: '2027년 1월 18일부터 로그인과 동기화를 잠시 쉬어요. 그 전에 백업 파일을 받아 두세요.',
  blocks: [
    '안녕하세요, 지금추천을 만들고 운영하는 오울입니다.',
    '개인 일정으로 당분간 서버 운영을 쉬어 가려고 합니다. **2027년 1월 18일 0시(한국 시간)부터** 아래 기능을 일시 중단합니다.',
    '**멈추는 기능**',
    ['로그인, 회원가입, 비밀번호 재설정', '기기 간 데이터 동기화', 'AI 추천(입력한 문장을 읽고 고르는 추천)', '의견 보내기, 오류 신고, YouTube로 듣기'],
    '**계속 쓸 수 있는 기능**',
    ['로그인 없이 쓰는 기본 추천(등록된 메뉴·곡 목록에서 고르기)', '취향 유형 테스트', '이 브라우저에 저장된 취향·즐겨찾기·추천 기록, 백업 파일 저장·불러오기'],
    '**계정과 데이터**',
    [
      '가입하신 계정 정보와 동기화된 데이터는 지우지 않고 그대로 보관합니다. 다시 열면 같은 계정으로 로그인할 수 있습니다.',
      '중단 기간에 계정이나 데이터 삭제를 원하시면 개인정보처리방침에 적힌 문의 이메일로 알려 주세요. 받은 날부터 10일 안에 처리합니다.',
      '만일에 대비해 전환 전에 **설정 → 데이터 관리 → 백업 파일 저장**으로 백업 파일을 받아 두시길 권합니다. 여러 기기에서 쓰셨다면 최신 데이터가 동기화됐는지 확인한 뒤 백업해 주세요.',
    ],
  ],
  closing: ['다시 여는 시점은 아직 정하지 않았습니다. 정해지면 이 사이트에서 알려 드리겠습니다.', '지금추천을 써 주셔서 감사합니다.'],
};
