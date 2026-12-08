# 서울대학교 관악 순환도로

정문 광장, 건물과 교통시설의 바탕은 참고 프로젝트 3d-School_Crash에서 가져왔다. 서울대학교의 건물 사진과 기존 프로젝트에 보관한 거리 사진을 참고해 정문, 301동과 303동 연결통로, 풍산마당, 관정관, 규장각의 외관을 다듬었다. 건물 외장재와 도로 포장의 무늬는 게임용으로 만들었다. [서울대학교 캠퍼스맵](https://map.snu.ac.kr/) [풍산마당 안내](https://map.snu.ac.kr/web/campus_tour_detail.action?divid=1&tour_seq=17) [관정관 남동쪽 거리뷰](https://kko.to/31Rtajq3u8) [규장각 진입로 거리뷰](https://kko.to/bnuCB94ZGS)

셔틀과 버스 및 승용차는 같은 프로젝트의 차량 형상을 바탕으로 만들었다. 버스에는 노선별 앞뒤 행선판, 후면 유리와 등화류를 추가했다. 노선별 정차 지점은 campus-transit.json을 참고했고 차선과 운행 간격은 게임용으로 조정했다.

도로와 지도 형상은 © OpenStreetMap contributors의 자료를 사용했다. Open Database License 1.0이 적용된다. [OpenStreetMap 저작권 안내](https://www.openstreetmap.org/copyright)

지형은 기존 캠퍼스 프로젝트에서 다듬은 높이 자료와 AWS Terrain Tiles를 사용했다. Global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey. 지형에는 도로 접속과 주행을 위한 높이 보정이 있다. [지형 데이터 출처](https://registry.opendata.aws/terrain-tiles/)

fir_tree.png, tree_b.png, tree_c.png, tree_d.png는 SuperTuxKart Black Forest의 수목 텍스처를 축소했다. oak.png는 tree_c.png의 수관 색을 바꿨다. Copyright 2018 Sven Andreas Belting. [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)

여름 지표색과 식생 분포에는 2025년 7월 10일 Sentinel-2 영상을 사용하고 구름과 그림자로 가려진 곳은 같은 해 6월, 7월, 9월의 관측으로 보완했다. 10m 격자를 게임 좌표에 맞춰 변환한 다음 도로, 계단, 운동장, 주차장과 연못을 지도 외곽선에 맞춰 그렸다. Contains modified Copernicus Sentinel data 2025. [Copernicus Sentinel 자료](https://dataspace.copernicus.eu/data-collections/copernicus-sentinel-data) [Earth Search 자료 설명](https://github.com/Element84/earth-search/blob/main/docs/collections/sentinel-2-l2a.md)

수목 위치와 높이는 WRI와 Meta의 수관 높이 추정 자료를 2m 격자로 변환해 배치했다. 나무의 종류, 줄기와 가지 모양은 게임용으로 만들었다. Version 2 High Resolution Canopy Height Maps by WRI and Meta, 2026. Source imagery for CHM © 2016 Vantor. 2026년 12월 2일 조회. [자료와 이용 조건](https://registry.opendata.aws/dataforgood-fb-forestsv2/) [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

생활관과 외곽 건물에는 기존 지도에 더해 Overture Maps의 2026년 11월 18일 건물 자료를 대조했다. 추가한 Overture 도형의 원천과 라이선스는 건물 외곽선 파일의 upstream 항목에서 확인할 수 있다. 지도에 외곽선이 없는 소규모 시설은 서울대학교 공식 좌표와 외관 사진을 기준으로 크기를 추정했다. 149동 본부석의 계단과 지붕, 151동 미술관의 비스듬한 하부와 유리 외벽은 사진과 건축 설명을 참고해 만들었다. [건물 외곽선과 자료 출처](campus-footprints.geojson) [Overture Maps 건물 자료](https://docs.overturemaps.org/guides/buildings/) [서울대학교 캠퍼스맵](https://map.snu.ac.kr/) [149동 본부석](https://map.snu.ac.kr/web/facility_detail.action?convinType=N&inst_seq=168) [151동 미술관 건축 설명](https://en.snu.ac.kr/snunow/snu_media/news?bbsidx=71578&md=v)

48-1동 전파천문대의 접시와 지지대는 서울대학교 자연과학대학 연구시설 사진을 참고해 모델링했다. 접시의 지름은 학교가 공개한 6m이고, 기울기와 받침대 크기는 사진에서 추정했다. [서울대학교 자연과학대학 연구시설](https://science.snu.ac.kr/research/institute/facility)

구름은 Greg Zaal의 파노라마에서 하늘 부분을 사용했다. 화면에 보이는 산은 관악산 일대의 고도 자료로 만들었다. [하늘 사진 원본](https://polyhaven.com/a/kloofendal_48d_partly_cloudy) [CC0](https://polyhaven.com/license)

도로 양쪽의 가로수, 주차 구간과 차선은 카카오맵 로드뷰에서 확인한 모습을 바탕으로 모델링했다. [서울대학교 정문 로드뷰](https://map.kakao.com/link/roadview/37.46676,126.94809)

음악과 자하연 분수의 물보라 입자는 SuperTuxKart 1.5의 공용 리소스를 사용한다. [에셋 라이선스 안내](https://supertuxkart.net/Licensing)

## 1978년 관악캠퍼스

1978년 정문 설치 사진을 보면 삼각형을 이루는 두 기둥 사이로 차도가 지난다. 사진에서 기둥과 차선의 폭을 비교해 정문 크기를 정하고, 게임의 차도가 그 아래를 지나도록 위치를 맞췄다. 중앙도서관 옛 본관은 1972년 도면과 서쪽 입면의 차양 기록을, 행정관은 학교가 공개한 초기 외관을 참고했다. [1978년 정문 사진, 인쇄면 44~45쪽](https://en.snu.ac.kr/webdata/uploads/eng/file/2020/02/SNU_in_Photos_for_Download_2018.pdf#page=23) [중앙도서관 본관 설계와 차양](https://friends.snu.ac.kr/?page_id=25) [행정관의 건축과 변천](https://www.snu.ac.kr/snunow/snu_story?bbsidx=123072&md=v)

1975년 1월 항공사진으로 초기 중앙도서관, 인문관, 사범관, 자연계 강의동과 대운동장의 배치를 대조했다. 3월 등교 사진의 어린 가로수와 통학버스 창틀, 10월 자하연 사진의 산책로와 벤치를 참고해 모델을 만들었다. 정문의 색에 관한 학교 기록이 서로 달라, 흑백 사진에서 보이는 철판과 하늘의 명암 차이를 기준으로 삼았다. 초기 관악사의 2층 건물과 북동쪽 주거 구역은 종합캠퍼스 건설 기록을 참고했다. 사진 원본은 게임에 넣지 않았다. [서울대학교 70주년 사진집, 인쇄면 28~35쪽](https://en.snu.ac.kr/webdata/uploads/eng/file/2020/02/SNU_in_Photos_for_Download_2018.pdf#page=15) [서울대 정문 기록](https://snu.ac.kr/about/history/history_record?bbsidx=134457&md=v) [관악캠퍼스 조성 기록](https://www.seoul.ac.kr/about/history/history_record?bbsidx=132625&md=v) [서울대학교 60년사](https://www.snu.ac.kr/webdata/uploads/kor/file/2020/02/snu60th.pdf#page=120)

옛 교수회관의 낮은 지붕과 튀어나온 현관은 관악캠퍼스 조성 당시 사진과 개축 전 사진을 참고했다. 같은 각도의 1978년 사진을 찾지 못해 두 기록에서 공통으로 보이는 건물 형태를 살렸다. [조성 당시 교수회관 방향 사진, 1973년 추정](https://archives.snu.ac.kr/DAS/H/H6/1/H6_1_01_P01.do?p_itidx=29881&p_itnumber=IT-2022-00052) [교수회관 개축 전후 사진](https://www.snu.ac.kr/snunow/snu_story?bbsidx=75745&md=v)

서울시 1978년 항공사진에서 대운동장 옆길, 중앙도서관과 행정관 진입로, 공대 공사장 남쪽 도로와 관악사 앞 갈림길을 확인했다. 공사장 남쪽에서 동쪽 길과 만날 때까지 약 420m에 걸쳐 도로 중심을 51개 지점으로 기록했다. 과거의 카트와 통학버스는 이 길로 돌아간다. 길의 폭, 경사와 턱 높이는 게임 지형에 맞춰 추정했다. 버스의 대수와 배차도 게임에서 정했다. [스마트서울맵 1978년 항공사진](https://map.seoul.go.kr/smgis2/short/6NZBs)

1978년 항공사진에서는 공학관 예정지에 이미 여러 동의 윤곽이 보인다. 공대에는 1977년 3월 특별지원이 결정됐고, 실제 이전은 1979년 6월부터 1980년 2월까지 이루어졌다. 이에 따라 건설 중인 동과 빈 작업장을 한 부지에 섞어 배치했다. 1979년 아크로폴리스 사진은 중앙부의 긴 계단, 잔디띠와 외벽의 창을 읽는 데 참고했다. 당시 13동은 가정학관이었다. [서울공대 70년사, 인쇄면 64~65쪽](https://eng.snu.ac.kr/sites/default/files/0229%20%EC%84%9C%EC%9A%B8%EA%B3%B5%EB%8C%80%20%EC%B7%A8%ED%95%A9%EB%B3%B8_%ED%81%AC%EA%B8%B0%EC%B6%95%EC%86%8C.pdf#page=34) [서울대 중앙도서관 소장 아크로폴리스 사진](https://www.snua.or.kr/magazine?md=v&seqidx=11958) [13동 가정학관 기록](https://archives.snu.ac.kr/DAS/H/H6/2/H6_2_02_P01.do?p_aridx=1961&p_arnumber=AR-2022-00054)

관악사와 파워플랜트 인근은 1978년 영상에서 판독한 윤곽을 기준으로 재구성했다. 낮은 직사각형 시설의 용도, 지붕 아래 가려진 외벽, 가로수의 정확한 수종과 나이, 하천 수량과 버스 운행 경로는 확인하지 못했다. 흙, 풀, 바위와 잎의 세부 무늬에는 다른 지역에서 촬영한 CC0 자료를 가공해 썼다. [Poly Haven 지표 자료와 라이선스](https://polyhaven.com/license) [paramecij의 식물 텍스처](https://opengameart.org/content/paramecijs-vegetation-base-texture-pack)

## 현재의 교수회관 진입로

순환도로 분기점에서 첫 굽이까지의 포장, 보도 턱, 건물과 식재는 카카오맵 로드뷰를 참고했다. 도로 폭과 차선은 사진을 게임 속 주행 위치와 대조해 맞췄다. [교수회관 진입로 로드뷰](https://map.kakao.com/link/roadview/37.455989,126.955211) [서울대학교 교수회관 오시는 길](https://www.snufacultyclub.com/sub01/sub03)
