export const projects = [
  {
    "id": "b4a82c13-00f9-421d-b39f-88a2dc05463d",
    "name": "test-app",
    "framework": "elit",
    "gitSource": {
      "provider": "github",
      "repo": "ondev/test-app",
      "branch": "main"
    },
    "createdAt": "2026-06-30T16:08:02.921Z",
    "webhookSecret": "116f1aa3fd83815ce0b9aa18c6cd1492fe18b6d0c920d7f88980e3649b8645c8",
    "slug": "test-app"
  },
  {
    "id": "7167f440-850e-4f1d-9220-ce9345ebbe3e",
    "name": "my-test-app",
    "framework": "static",
    "gitSource": {
      "provider": "github",
      "repo": "vercel/next.js",
      "branch": "canary"
    },
    "createdAt": "2026-06-30T16:29:48.061Z",
    "slug": "my-test-app"
  },
  {
    "id": "06539d51-1d2b-4be9-b325-b779cbfc635d",
    "name": "static-test",
    "framework": "static",
    "gitSource": {
      "provider": "github",
      "repo": "octocat/Spoon-Knife",
      "branch": "main"
    },
    "createdAt": "2026-06-30T16:58:08.389Z",
    "webhookSecret": "f232637e5a49aa6bf9b79af59453da3f6b4636002301e57ef983597248afeced",
    "slug": "static-test"
  },
  {
    "id": "23051619-0b98-4383-81ae-000a9feadf74",
    "name": "gitlab-test",
    "framework": "static",
    "gitSource": {
      "provider": "gitlab",
      "repo": "test/repo",
      "branch": "main"
    },
    "webhookSecret": "4cd54ede93e0e515994a412cc9b086cc944179894e1159144d95560a396c53a9",
    "createdAt": "2026-06-30T20:29:40.278Z",
    "slug": "gitlab-test"
  },
  {
    "id": "ee4e6b6a-cf95-4cd0-a84d-d00a69187b7e",
    "name": "audit-test-renamed",
    "framework": "static",
    "gitSource": {
      "provider": "github",
      "repo": "",
      "branch": "develop"
    },
    "webhookSecret": "ef6e5b168d43713993ef02bdfd9b15c7eb79f68485fc087f6641490db42edefc",
    "createdAt": "2026-07-01T13:43:55.949Z",
    "ownerId": "legacy-admin",
    "slug": "audit-test-renamed"
  },
  {
    "id": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "name": "pagination-test",
    "framework": "static",
    "gitSource": {
      "provider": "github",
      "repo": "",
      "branch": "main"
    },
    "webhookSecret": "a52ae994623655b0427cee8c2b21d89c2331c8bf48afd1db9889139060a093af",
    "createdAt": "2026-07-01T13:44:38.278Z",
    "ownerId": "legacy-admin",
    "slug": "pagination-test"
  },
  {
    "id": "45c34a4c-ac92-40a5-b92e-5e88068fe63a",
    "name": "failure-isolation-test",
    "framework": "static",
    "gitSource": {
      "provider": "github",
      "repo": "",
      "branch": "main"
    },
    "webhookSecret": "2bf422e3e32b99338e951b7201e74dfd7b420d3b2411722067b7da680c31fda5",
    "createdAt": "2026-07-01T13:48:55.556Z",
    "ownerId": "legacy-admin",
    "slug": "failure-isolation-test"
  },
  {
    "id": "bbc05d6c-97d8-487a-9a00-668560838b84",
    "name": "post-restore-test",
    "framework": "static",
    "gitSource": {
      "provider": "github",
      "repo": "",
      "branch": "main"
    },
    "webhookSecret": "b411b2bb0739b5488a9d9abdc3de6f228ff414231b829dde54fc744e9740b68d",
    "createdAt": "2026-07-01T13:49:21.636Z",
    "ownerId": "legacy-admin",
    "slug": "post-restore-test"
  },
  {
    "id": "92da8bb5-3527-4552-86b1-426e9ad38ffa",
    "name": "devOS",
    "slug": "devos",
    "framework": "auto",
    "engine": "bun",
    "gitSource": {
      "provider": "github",
      "repo": "n-devs/devOS",
      "branch": "devin/1773664369-init-kernel"
    },
    "webhookSecret": "a81aef136d7ab7e9c5baee474d3e2f54740e31d388ce311466305cb00dfa9836",
    "createdAt": "2026-07-05T19:48:20.407Z",
    "ownerId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "customScripts": {
      "dev": "bun run --watch index.ts",
      "start": "bun run index.ts",
      "typecheck": "bunx tsc --noEmit"
    },
    "installScript": "",
    "buildScript": "",
    "startScript": "start"
  }
];
