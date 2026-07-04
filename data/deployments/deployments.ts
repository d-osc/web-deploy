export const deployments = [
  {
    "id": "04ec913c-6e74-438a-aba1-d7f785f218ac",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-06-30T16:58:08.400Z",
    "jobName": "build-04ec913c-6e74-438a-aba1-d7f785f218ac",
    "imageTag": "harbor.127.0.0.1.sslip.io:8443/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:04ec913c-6e74-438a-aba1-d7f785f218ac",
    "errorMessage": "Job has reached the specified backoff limit",
    "finishedAt": "2026-06-30T16:58:33.520Z"
  },
  {
    "id": "dada5a20-f3ab-491a-8bd9-9c9d4dfef79c",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-06-30T17:01:51.730Z",
    "jobName": "build-dada5a20-f3ab-491a-8bd9-9c9d4dfef79c",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:dada5a20-f3ab-491a-8bd9-9c9d4dfef79c",
    "finishedAt": "2026-06-30T17:02:11.834Z"
  },
  {
    "id": "cfc5d564-d3ec-46fd-9d8a-f02675fedb09",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-06-30T17:09:53.373Z",
    "jobName": "build-cfc5d564-d3ec-46fd-9d8a-f02675fedb09",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:cfc5d564-d3ec-46fd-9d8a-f02675fedb09",
    "errorMessage": "Deploy failed: HTTP-Code: 404\nMessage: Unknown API Status Code!\nBody: \"{\\\"kind\\\":\\\"Status\\\",\\\"apiVersion\\\":\\\"v1\\\",\\\"metadata\\\":{},\\\"status\\\":\\\"Failure\\\",\\\"message\\\":\\\"ingresses.networking.k8s.io \\\\\\\"app-cfc5d564-d3ec-46fd-9d8a-f02675fedb09\\\\\\\" not found\\\",\\\"reason\\\":\\\"NotFound\\\",\\\"details\\\":{\\\"name\\\":\\\"app-cfc5d564-d3ec-46fd-9d8a-f02675fedb09\\\",\\\"group\\\":\\\"networking.k8s.io\\\",\\\"kind\\\":\\\"ingresses\\\"},\\\"code\\\":404}\\n\"\nHeaders: {\"audit-id\":\"e512a6e1-76fd-4b56-ae3a-93dfbdada49a\",\"cache-control\":\"no-cache, private\",\"connection\":\"close\",\"content-length\":\"304\",\"content-type\":\"application/json\",\"date\":\"Tue, 30 Jun 2026 17:10:09 GMT\",\"x-kubernetes-pf-flowschema-uid\":\"455c8120-97a2-4372-95dd-9fafceca4ff7\",\"x-kubernetes-pf-prioritylevel-uid\":\"4d8d0eb4-61c4-4c6b-b3da-239fbed0b430\"}",
    "finishedAt": "2026-06-30T17:10:08.489Z"
  },
  {
    "id": "3992a12a-43e3-41e0-a9bd-3a8ba3802cce",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-06-30T17:12:01.984Z",
    "jobName": "build-3992a12a-43e3-41e0-a9bd-3a8ba3802cce",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:3992a12a-43e3-41e0-a9bd-3a8ba3802cce",
    "errorMessage": "Deploy failed: HTTP-Code: 404\nMessage: Unknown API Status Code!\nBody: \"{\\\"kind\\\":\\\"Status\\\",\\\"apiVersion\\\":\\\"v1\\\",\\\"metadata\\\":{},\\\"status\\\":\\\"Failure\\\",\\\"message\\\":\\\"deployments.apps \\\\\\\"app-3992a12a-43e3-41e0-a9bd-3a8ba3802cce\\\\\\\" not found\\\",\\\"reason\\\":\\\"NotFound\\\",\\\"details\\\":{\\\"name\\\":\\\"app-3992a12a-43e3-41e0-a9bd-3a8ba3802cce\\\",\\\"group\\\":\\\"apps\\\",\\\"kind\\\":\\\"deployments\\\"},\\\"code\\\":404}\\n\"\nHeaders: {\"audit-id\":\"3dd28e4e-88b9-4efc-86cb-4949274b0bf8\",\"cache-control\":\"no-cache, private\",\"connection\":\"close\",\"content-length\":\"282\",\"content-type\":\"application/json\",\"date\":\"Tue, 30 Jun 2026 17:12:18 GMT\",\"x-kubernetes-pf-flowschema-uid\":\"455c8120-97a2-4372-95dd-9fafceca4ff7\",\"x-kubernetes-pf-prioritylevel-uid\":\"4d8d0eb4-61c4-4c6b-b3da-239fbed0b430\"}",
    "finishedAt": "2026-06-30T17:12:17.447Z"
  },
  {
    "id": "c066af0b-74ac-4081-8fbc-b29cf5b50c4b",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-06-30T17:13:12.087Z",
    "jobName": "build-c066af0b-74ac-4081-8fbc-b29cf5b50c4b",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:c066af0b-74ac-4081-8fbc-b29cf5b50c4b",
    "errorMessage": "Deploy failed: HTTP-Code: 404\nMessage: Unknown API Status Code!\nBody: \"{\\\"kind\\\":\\\"Status\\\",\\\"apiVersion\\\":\\\"v1\\\",\\\"metadata\\\":{},\\\"status\\\":\\\"Failure\\\",\\\"message\\\":\\\"ingresses.networking.k8s.io \\\\\\\"app-c066af0b-74ac-4081-8fbc-b29cf5b50c4b\\\\\\\" not found\\\",\\\"reason\\\":\\\"NotFound\\\",\\\"details\\\":{\\\"name\\\":\\\"app-c066af0b-74ac-4081-8fbc-b29cf5b50c4b\\\",\\\"group\\\":\\\"networking.k8s.io\\\",\\\"kind\\\":\\\"ingresses\\\"},\\\"code\\\":404}\\n\"\nHeaders: {\"audit-id\":\"fcf523c1-0794-44ea-b565-7d608c517458\",\"cache-control\":\"no-cache, private\",\"connection\":\"close\",\"content-length\":\"304\",\"content-type\":\"application/json\",\"date\":\"Tue, 30 Jun 2026 17:13:27 GMT\",\"x-kubernetes-pf-flowschema-uid\":\"455c8120-97a2-4372-95dd-9fafceca4ff7\",\"x-kubernetes-pf-prioritylevel-uid\":\"4d8d0eb4-61c4-4c6b-b3da-239fbed0b430\"}",
    "finishedAt": "2026-06-30T17:13:27.188Z"
  },
  {
    "id": "c82ba523-1e4d-4969-b01f-e3b9e1ba0ccc",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-06-30T17:14:35.748Z",
    "jobName": "build-c82ba523-1e4d-4969-b01f-e3b9e1ba0ccc",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:c82ba523-1e4d-4969-b01f-e3b9e1ba0ccc",
    "errorMessage": "Deploy timed out after 10 minutes",
    "finishedAt": "2026-06-30T17:24:56.750Z"
  },
  {
    "id": "1d821ae2-44f4-483d-bb4e-41034dab5b17",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-06-30T17:34:04.227Z",
    "jobName": "build-1d821ae2-44f4-483d-bb4e-41034dab5b17",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:1d821ae2-44f4-483d-bb4e-41034dab5b17",
    "url": "http://1d821ae2-44f4-483d-bb4e-41034dab5b17.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-06-30T17:34:29.366Z"
  },
  {
    "id": "362eac22-c56a-479b-9729-ed01bf9131ba",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-06-30T17:35:21.126Z",
    "jobName": "build-362eac22-c56a-479b-9729-ed01bf9131ba",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:362eac22-c56a-479b-9729-ed01bf9131ba",
    "url": "http://362eac22-c56a-479b-9729-ed01bf9131ba.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-06-30T17:35:46.278Z"
  },
  {
    "id": "bf4b92b8-71fb-47b1-a9ba-9b63124ee9ab",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-06-30T17:55:46.890Z",
    "jobName": "build-bf4b92b8-71fb-47b1-a9ba-9b63124ee9ab",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:bf4b92b8-71fb-47b1-a9ba-9b63124ee9ab",
    "url": "http://bf4b92b8-71fb-47b1-a9ba-9b63124ee9ab.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-06-30T17:56:12.120Z"
  },
  {
    "id": "afe2865f-143e-4d2a-aacf-4ea15f03320c",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-06-30T18:01:48.316Z",
    "jobName": "build-afe2865f-143e-4d2a-aacf-4ea15f03320c",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:afe2865f-143e-4d2a-aacf-4ea15f03320c",
    "url": "http://afe2865f-143e-4d2a-aacf-4ea15f03320c.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-06-30T18:02:13.530Z"
  },
  {
    "id": "76bc53bd-2778-4c26-9153-a8c91aa1c25d",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-06-30T18:01:59.648Z",
    "jobName": "build-76bc53bd-2778-4c26-9153-a8c91aa1c25d",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:76bc53bd-2778-4c26-9153-a8c91aa1c25d",
    "url": "http://76bc53bd-2778-4c26-9153-a8c91aa1c25d.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-06-30T18:02:19.836Z"
  },
  {
    "id": "f38534a6-ac3b-400f-ae79-3572a58cffbb",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-06-30T18:02:09.132Z",
    "jobName": "build-f38534a6-ac3b-400f-ae79-3572a58cffbb",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:f38534a6-ac3b-400f-ae79-3572a58cffbb",
    "url": "http://f38534a6-ac3b-400f-ae79-3572a58cffbb.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-06-30T18:02:29.277Z"
  },
  {
    "id": "fa786252-7738-46da-8355-2391717f384c",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-06-30T18:12:33.518Z",
    "jobName": "build-fa786252-7738-46da-8355-2391717f384c",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:fa786252-7738-46da-8355-2391717f384c",
    "k8sDeployment": "app-fa786252-7738-46da-8355-2391717f384c",
    "url": "http://fa786252-7738-46da-8355-2391717f384c.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-06-30T18:12:58.696Z"
  },
  {
    "id": "37674eb9-9d46-4872-a4fb-eb52ebf9d172",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-06-30T18:36:29.104Z",
    "jobName": "build-37674eb9-9d46-4872-a4fb-eb52ebf9d172",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:37674eb9-9d46-4872-a4fb-eb52ebf9d172",
    "k8sDeployment": "app-37674eb9-9d46-4872-a4fb-eb52ebf9d172",
    "url": "http://37674eb9-9d46-4872-a4fb-eb52ebf9d172.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-06-30T18:36:54.306Z"
  },
  {
    "id": "e4d269d0-2526-4818-8b61-f2bd43262fac",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "rollback",
      "ref": "fa786252-7738-46da-8355-2391717f384c",
      "sha": "HEAD"
    },
    "status": "ready",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:fa786252-7738-46da-8355-2391717f384c",
    "rolledBackFrom": "fa786252-7738-46da-8355-2391717f384c",
    "createdAt": "2026-06-30T19:35:16.907Z",
    "k8sDeployment": "app-e4d269d0-2526-4818-8b61-f2bd43262fac",
    "url": "http://e4d269d0-2526-4818-8b61-f2bd43262fac.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-06-30T19:35:22.065Z"
  },
  {
    "id": "f1149df1-8a2b-4c6b-a1db-1e929a40cf22",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "abc123def456"
    },
    "status": "ready",
    "createdAt": "2026-06-30T19:51:51.451Z",
    "jobName": "build-f1149df1-8a2b-4c6b-a1db-1e929a40cf22",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:f1149df1-8a2b-4c6b-a1db-1e929a40cf22",
    "k8sDeployment": "app-f1149df1-8a2b-4c6b-a1db-1e929a40cf22",
    "url": "http://f1149df1-8a2b-4c6b-a1db-1e929a40cf22.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-06-30T19:52:16.634Z"
  },
  {
    "id": "343e2f16-123d-4a1b-9ab5-e6be9aeb8240",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "abc"
    },
    "status": "ready",
    "createdAt": "2026-06-30T19:52:18.717Z",
    "jobName": "build-343e2f16-123d-4a1b-9ab5-e6be9aeb8240",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:343e2f16-123d-4a1b-9ab5-e6be9aeb8240",
    "k8sDeployment": "app-343e2f16-123d-4a1b-9ab5-e6be9aeb8240",
    "url": "http://343e2f16-123d-4a1b-9ab5-e6be9aeb8240.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-06-30T19:52:38.899Z"
  },
  {
    "id": "e89006a1-0000-45d7-a90a-d3a55e9f324b",
    "projectId": "23051619-0b98-4383-81ae-000a9feadf74",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "deadbeefcafebabe1234567890abcdef12345678"
    },
    "status": "failed",
    "createdAt": "2026-06-30T20:29:40.616Z",
    "jobName": "build-e89006a1-0000-45d7-a90a-d3a55e9f324b",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/23051619-0b98-4383-81ae-000a9feadf74:e89006a1-0000-45d7-a90a-d3a55e9f324b",
    "errorMessage": "Job has reached the specified backoff limit",
    "finishedAt": "2026-06-30T20:29:45.698Z"
  },
  {
    "id": "6de0cea9-41cd-4df6-8312-2956a8f63abd",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "feature/foo",
      "sha": "abc123def456789012345678901234567890abcd"
    },
    "status": "destroyed",
    "kind": "preview",
    "prNumber": 42,
    "prTitle": "feat: add awesome thing",
    "prUrl": "https://github.com/test/repo/pull/42",
    "previewHost": "pr-42",
    "createdAt": "2026-07-01T02:43:49.183Z",
    "jobName": "build-6de0cea9-41cd-4df6-8312-2956a8f63abd",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:6de0cea9-41cd-4df6-8312-2956a8f63abd",
    "errorMessage": "Job has reached the specified backoff limit",
    "finishedAt": "2026-07-01T02:43:59.770Z",
    "destroyedAt": "2026-07-01T02:44:50.187Z"
  },
  {
    "id": "98e21d15-c75d-4e15-9c90-3fee43c06985",
    "projectId": "23051619-0b98-4383-81ae-000a9feadf74",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "feature/bar",
      "sha": "feedfacefeedfacefeedfacefeedfacefeedface"
    },
    "status": "destroyed",
    "kind": "preview",
    "prNumber": 7,
    "prTitle": "feat: gitlab mr preview",
    "prUrl": "https://gitlab.com/test/repo/-/merge_requests/7",
    "previewHost": "pr-7",
    "createdAt": "2026-07-01T02:45:16.760Z",
    "jobName": "build-98e21d15-c75d-4e15-9c90-3fee43c06985",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/23051619-0b98-4383-81ae-000a9feadf74:98e21d15-c75d-4e15-9c90-3fee43c06985",
    "destroyedAt": "2026-07-01T02:45:16.825Z"
  },
  {
    "id": "ff08d4ad-ff4f-416d-9fbb-5265c287bcd9",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "feature/up",
      "sha": "1112223334445556667778889990001112223334"
    },
    "status": "destroyed",
    "kind": "preview",
    "prNumber": 99,
    "prTitle": "sync test",
    "prUrl": "https://github.com/test/repo/pull/99",
    "previewHost": "pr-99",
    "createdAt": "2026-07-01T02:45:32.765Z",
    "jobName": "build-ff08d4ad-ff4f-416d-9fbb-5265c287bcd9",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:ff08d4ad-ff4f-416d-9fbb-5265c287bcd9",
    "destroyedAt": "2026-07-01T02:45:33.212Z"
  },
  {
    "id": "0ef186ed-fe99-4325-9f7d-097e396f5206",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-07-01T05:22:40.829Z",
    "jobName": "build-0ef186ed-fe99-4325-9f7d-097e396f5206",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:0ef186ed-fe99-4325-9f7d-097e396f5206",
    "k8sDeployment": "app-0ef186ed-fe99-4325-9f7d-097e396f5206",
    "url": "http://0ef186ed-fe99-4325-9f7d-097e396f5206.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-07-01T05:23:16.052Z"
  },
  {
    "id": "2cbc3bae-8f05-4356-9977-3405cf4fca3e",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-07-01T05:22:44.593Z",
    "jobName": "build-2cbc3bae-8f05-4356-9977-3405cf4fca3e",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:2cbc3bae-8f05-4356-9977-3405cf4fca3e",
    "k8sDeployment": "app-2cbc3bae-8f05-4356-9977-3405cf4fca3e",
    "url": "http://2cbc3bae-8f05-4356-9977-3405cf4fca3e.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-07-01T05:23:14.813Z"
  },
  {
    "id": "1e6eafa2-dabf-4b3c-9a1b-1d5c65800b64",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-07-01T05:25:38.041Z",
    "jobName": "build-1e6eafa2-dabf-4b3c-9a1b-1d5c65800b64",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:1e6eafa2-dabf-4b3c-9a1b-1d5c65800b64",
    "k8sDeployment": "app-1e6eafa2-dabf-4b3c-9a1b-1d5c65800b64",
    "url": "http://1e6eafa2-dabf-4b3c-9a1b-1d5c65800b64.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-07-01T05:26:08.211Z"
  },
  {
    "id": "23e74b75-de66-4db5-8fdf-5fff5f32e3ab",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-07-01T05:29:29.346Z",
    "jobName": "build-23e74b75-de66-4db5-8fdf-5fff5f32e3ab",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:23e74b75-de66-4db5-8fdf-5fff5f32e3ab",
    "k8sDeployment": "app-23e74b75-de66-4db5-8fdf-5fff5f32e3ab",
    "url": "http://23e74b75-de66-4db5-8fdf-5fff5f32e3ab.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-07-01T05:29:59.615Z"
  },
  {
    "id": "a48cfa49-5214-4683-9ca4-800f3b44e456",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-07-01T05:58:50.280Z",
    "errorMessage": "Superseded by 802d2b2c-da2e-448f-a36d-4a6f48d97255",
    "finishedAt": "2026-07-01T05:59:25.671Z",
    "jobName": "build-a48cfa49-5214-4683-9ca4-800f3b44e456",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:a48cfa49-5214-4683-9ca4-800f3b44e456",
    "k8sDeployment": "app-a48cfa49-5214-4683-9ca4-800f3b44e456",
    "url": "http://a48cfa49-5214-4683-9ca4-800f3b44e456.127.0.0.1.sslip.io:8080/"
  },
  {
    "id": "802d2b2c-da2e-448f-a36d-4a6f48d97255",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-07-01T05:58:50.322Z",
    "jobName": "build-802d2b2c-da2e-448f-a36d-4a6f48d97255",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:802d2b2c-da2e-448f-a36d-4a6f48d97255",
    "k8sDeployment": "app-802d2b2c-da2e-448f-a36d-4a6f48d97255",
    "url": "http://802d2b2c-da2e-448f-a36d-4a6f48d97255.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-07-01T05:59:25.702Z"
  },
  {
    "id": "a9498c2f-5819-40c2-9f3f-9b5355bdd151",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T06:04:06.314Z",
    "errorMessage": "Superseded by e85b77cb-ff1c-4d52-a5c7-d1738fe32692",
    "finishedAt": "2026-07-01T06:04:06.359Z"
  },
  {
    "id": "e85b77cb-ff1c-4d52-a5c7-d1738fe32692",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-07-01T06:04:06.345Z",
    "jobName": "build-e85b77cb-ff1c-4d52-a5c7-d1738fe32692",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:e85b77cb-ff1c-4d52-a5c7-d1738fe32692",
    "k8sDeployment": "app-e85b77cb-ff1c-4d52-a5c7-d1738fe32692",
    "url": "http://e85b77cb-ff1c-4d52-a5c7-d1738fe32692.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-07-01T06:04:36.545Z"
  },
  {
    "id": "2dee1340-034f-4f62-ad3d-56f954311352",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T06:31:47.759Z",
    "jobName": "build-2dee1340-034f-4f62-ad3d-56f954311352",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:2dee1340-034f-4f62-ad3d-56f954311352",
    "errorMessage": "Cancelled by user",
    "finishedAt": "2026-07-01T06:32:02.191Z"
  },
  {
    "id": "4749c17c-58d8-44ec-a8ef-9eae6ce03947",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T06:32:11.128Z",
    "jobName": "build-4749c17c-58d8-44ec-a8ef-9eae6ce03947",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:4749c17c-58d8-44ec-a8ef-9eae6ce03947",
    "k8sDeployment": "app-4749c17c-58d8-44ec-a8ef-9eae6ce03947",
    "url": "http://4749c17c-58d8-44ec-a8ef-9eae6ce03947.127.0.0.1.sslip.io:8080/",
    "errorMessage": "Cancelled by user",
    "finishedAt": "2026-07-01T06:32:29.754Z"
  },
  {
    "id": "700b927a-838f-4bd5-81bc-4c98b28b117b",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-07-01T06:33:22.446Z",
    "jobName": "build-700b927a-838f-4bd5-81bc-4c98b28b117b",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:700b927a-838f-4bd5-81bc-4c98b28b117b",
    "k8sDeployment": "app-700b927a-838f-4bd5-81bc-4c98b28b117b",
    "url": "http://700b927a-838f-4bd5-81bc-4c98b28b117b.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-07-01T06:33:53.222Z"
  },
  {
    "id": "437da87f-7e05-46c1-aac6-4865dc54e2f8",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T06:34:21.173Z",
    "jobName": "build-437da87f-7e05-46c1-aac6-4865dc54e2f8",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:437da87f-7e05-46c1-aac6-4865dc54e2f8",
    "errorMessage": "Superseded by f12c5004-c8b3-4a16-b8b6-9392432e7edb",
    "finishedAt": "2026-07-01T06:34:34.703Z"
  },
  {
    "id": "f12c5004-c8b3-4a16-b8b6-9392432e7edb",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T06:34:34.670Z",
    "jobName": "build-f12c5004-c8b3-4a16-b8b6-9392432e7edb",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:f12c5004-c8b3-4a16-b8b6-9392432e7edb",
    "errorMessage": "Cancelled by user",
    "finishedAt": "2026-07-01T06:34:39.770Z"
  },
  {
    "id": "3603f85f-ee1a-4fca-85c6-c650f72fdb54",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-07-01T06:35:09.434Z",
    "jobName": "build-3603f85f-ee1a-4fca-85c6-c650f72fdb54",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:3603f85f-ee1a-4fca-85c6-c650f72fdb54",
    "k8sDeployment": "app-3603f85f-ee1a-4fca-85c6-c650f72fdb54",
    "url": "http://3603f85f-ee1a-4fca-85c6-c650f72fdb54.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-07-01T06:35:39.667Z"
  },
  {
    "id": "39aa68af-01f2-40f4-813d-42eb722ef421",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T08:07:22.811Z",
    "jobName": "build-39aa68af-01f2-40f4-813d-42eb722ef421",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:39aa68af-01f2-40f4-813d-42eb722ef421",
    "errorMessage": "Job has reached the specified backoff limit",
    "finishedAt": "2026-07-01T08:07:32.940Z"
  },
  {
    "id": "7f4474ef-e1dc-4314-ad6c-2d5ec53732d6",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-07-01T08:13:18.527Z",
    "jobName": "build-7f4474ef-e1dc-4314-ad6c-2d5ec53732d6",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:7f4474ef-e1dc-4314-ad6c-2d5ec53732d6",
    "k8sDeployment": "app-7f4474ef-e1dc-4314-ad6c-2d5ec53732d6",
    "url": "http://7f4474ef-e1dc-4314-ad6c-2d5ec53732d6.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-07-01T08:13:48.772Z"
  },
  {
    "id": "7f889153-5d25-44e1-a506-a8176ef8b035",
    "projectId": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-07-01T08:19:18.593Z",
    "jobName": "build-7f889153-5d25-44e1-a506-a8176ef8b035",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/06539d51-1d2b-4be9-b325-b779cbfc635d:7f889153-5d25-44e1-a506-a8176ef8b035",
    "k8sDeployment": "app-7f889153-5d25-44e1-a506-a8176ef8b035",
    "url": "http://7f889153-5d25-44e1-a506-a8176ef8b035.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-07-01T08:19:48.848Z"
  },
  {
    "id": "a90e4933-9965-4fdf-9eec-f3f824f5dda0",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T16:20:33.785Z",
    "jobName": "build-a90e4933-9965-4fdf-9eec-f3f824f5dda0",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/b9baef1b-5c2a-45bc-b9ee-d7629accf71a:a90e4933-9965-4fdf-9eec-f3f824f5dda0",
    "errorMessage": "Job has reached the specified backoff limit",
    "finishedAt": "2026-07-01T16:20:43.877Z"
  },
  {
    "id": "f22bd748-ae25-4a3e-95b5-7a35e5c64cf5",
    "projectId": "988a95ca-52ae-4a2f-a6a4-9efbcac9d163",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "ready",
    "createdAt": "2026-07-01T17:41:10.343Z",
    "jobName": "build-f22bd748-ae25-4a3e-95b5-7a35e5c64cf5",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/988a95ca-52ae-4a2f-a6a4-9efbcac9d163:f22bd748-ae25-4a3e-95b5-7a35e5c64cf5",
    "k8sDeployment": "app-f22bd748-ae25-4a3e-95b5-7a35e5c64cf5",
    "url": "http://f22bd748-ae25-4a3e-95b5-7a35e5c64cf5.127.0.0.1.sslip.io:8080/",
    "finishedAt": "2026-07-01T17:42:25.622Z"
  },
  {
    "id": "c4369643-dbbc-4608-86cf-0610eb461395",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T17:44:54.942Z",
    "jobName": "build-c4369643-dbbc-4608-86cf-0610eb461395",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/b9baef1b-5c2a-45bc-b9ee-d7629accf71a:c4369643-dbbc-4608-86cf-0610eb461395",
    "errorMessage": "Job has reached the specified backoff limit",
    "finishedAt": "2026-07-01T17:45:00.012Z"
  },
  {
    "id": "b308e868-cac5-45e0-98bb-8ced8d593962",
    "projectId": "f47a3eee-d288-462f-b7fc-91562deef606",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T17:45:24.949Z",
    "jobName": "build-b308e868-cac5-45e0-98bb-8ced8d593962",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/f47a3eee-d288-462f-b7fc-91562deef606:b308e868-cac5-45e0-98bb-8ced8d593962",
    "errorMessage": "Job has reached the specified backoff limit",
    "finishedAt": "2026-07-01T17:45:30.009Z"
  },
  {
    "id": "43987b02-ce38-4009-85d8-dd6f53014a40",
    "projectId": "f47a3eee-d288-462f-b7fc-91562deef606",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T17:45:42.361Z",
    "jobName": "build-43987b02-ce38-4009-85d8-dd6f53014a40",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/f47a3eee-d288-462f-b7fc-91562deef606:43987b02-ce38-4009-85d8-dd6f53014a40",
    "errorMessage": "Job has reached the specified backoff limit",
    "finishedAt": "2026-07-01T17:45:47.427Z"
  },
  {
    "id": "9d4cb4b1-3562-49f3-af52-5597d05607fb",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T17:53:07.283Z",
    "jobName": "build-9d4cb4b1-3562-49f3-af52-5597d05607fb",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/b9baef1b-5c2a-45bc-b9ee-d7629accf71a:9d4cb4b1-3562-49f3-af52-5597d05607fb",
    "errorMessage": "Job has reached the specified backoff limit",
    "finishedAt": "2026-07-01T17:53:12.521Z"
  },
  {
    "id": "d7636db4-c851-4338-8536-512d70dd50ab",
    "projectId": "0ad2ece8-f8f3-4643-86bc-fd33cf79489c",
    "framework": "static",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T17:53:30.057Z",
    "jobName": "build-d7636db4-c851-4338-8536-512d70dd50ab",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/0ad2ece8-f8f3-4643-86bc-fd33cf79489c:d7636db4-c851-4338-8536-512d70dd50ab",
    "errorMessage": "Job has reached the specified backoff limit",
    "finishedAt": "2026-07-01T17:53:35.129Z"
  },
  {
    "id": "286b0e92-5be0-4f99-a5de-44e433854a23",
    "projectId": "988a95ca-52ae-4a2f-a6a4-9efbcac9d163",
    "framework": "vite",
    "source": {
      "type": "git",
      "ref": "main",
      "sha": "HEAD"
    },
    "status": "failed",
    "createdAt": "2026-07-01T17:57:16.608Z",
    "jobName": "build-286b0e92-5be0-4f99-a5de-44e433854a23",
    "imageTag": "harbor-core.harbor.svc.cluster.local:80/web-deploy/988a95ca-52ae-4a2f-a6a4-9efbcac9d163:286b0e92-5be0-4f99-a5de-44e433854a23",
    "errorMessage": "Job has reached the specified backoff limit",
    "finishedAt": "2026-07-01T17:58:51.820Z"
  }
];
