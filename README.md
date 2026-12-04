# 광교 SCREENX 예매 현황

CGV 광교의 《어벤져스: 둠스데이》 SCREENX 회차를 2026년 12월 20일 관람분부터 표시합니다.

- 공개된 [광교 상영시간표](https://moviebara.com/cinema/cgv-gwanggyo)에서 실제 날짜, 영화, SCREENX가 모두 적힌 회차만 기록합니다.
- 날짜 선택 버튼만 보이거나 공개 시간표 범위가 짧으면 해당 회차는 미확인 상태입니다. 처음 확인 시각은 실제 예매 오픈 시각과 다를 수 있습니다.
- Actions가 5분 간격으로 조회하도록 설정되어 있습니다. 실제 실행과 공개 시간표 반영은 지연될 수 있습니다.

## GitHub Pages 배포

1. 이 프로젝트의 파일을 공개 GitHub 저장소의 `main` 브랜치에 올립니다.
2. **Settings → Pages → Source**를 **GitHub Actions**로 지정합니다.
3. **Actions → Publish dashboard → Run workflow**로 첫 배포를 시작합니다.
4. **Actions → SCREENX timetable → Run workflow**로 첫 자동 조회가 잘 작동하는지 확인합니다.

로컬에서 시간표를 조회하려면 `python3 monitor.py`를 실행합니다. 웹 화면은 `python3 -m http.server --directory docs`로 확인할 수 있습니다.
