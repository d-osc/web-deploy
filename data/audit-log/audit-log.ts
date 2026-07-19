export const events = [
  {
    "id": "eb23bc4e-ec4a-44c2-a03b-48329f8aef0c",
    "timestamp": "2026-07-01T13:43:31.170Z",
    "actorUserId": null,
    "actorUsername": null,
    "action": "auth.login",
    "metadata": {
      "provider": "password",
      "legacy": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "ff06d434-a8b6-41a1-928c-e69857a42207",
    "timestamp": "2026-07-01T13:43:55.833Z",
    "actorUserId": null,
    "actorUsername": null,
    "action": "auth.login",
    "metadata": {
      "provider": "password",
      "legacy": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "11fb63f6-aef0-4258-9c13-2ce89e2e56f8",
    "timestamp": "2026-07-01T13:43:55.951Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "project.create",
    "projectId": "ee4e6b6a-cf95-4cd0-a84d-d00a69187b7e",
    "metadata": {
      "name": "audit-test",
      "framework": "static"
    },
    "ipAddress": "::1"
  },
  {
    "id": "ea573c5f-2f36-4e12-af23-956ded811670",
    "timestamp": "2026-07-01T13:43:56.153Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "project.update",
    "projectId": "ee4e6b6a-cf95-4cd0-a84d-d00a69187b7e",
    "metadata": {
      "fieldsChanged": [
        "name",
        "branch"
      ],
      "from": {
        "name": "audit-test",
        "framework": "static",
        "branch": "main",
        "repo": ""
      },
      "to": {
        "name": "audit-test-renamed",
        "framework": "static",
        "branch": "develop",
        "repo": ""
      }
    },
    "ipAddress": "::1"
  },
  {
    "id": "270e68bf-5897-4617-a4df-72a46dabfff0",
    "timestamp": "2026-07-01T13:43:56.209Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "ee4e6b6a-cf95-4cd0-a84d-d00a69187b7e",
    "metadata": {
      "keys": [
        {
          "key": "FOO",
          "scope": "runtime"
        },
        {
          "key": "BAZ",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "95b563ce-eb00-4d7e-ac4a-b218678b455d",
    "timestamp": "2026-07-01T13:44:14.922Z",
    "actorUserId": null,
    "actorUsername": null,
    "action": "auth.login",
    "metadata": {
      "provider": "password",
      "legacy": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "48e30d63-971d-4c04-8c97-e1c69527bf7e",
    "timestamp": "2026-07-01T13:44:20.279Z",
    "actorUserId": null,
    "actorUsername": null,
    "action": "auth.login",
    "metadata": {
      "provider": "password",
      "legacy": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "bda0b2a8-7e98-424f-8f00-70afdc08265f",
    "timestamp": "2026-07-01T13:44:38.154Z",
    "actorUserId": null,
    "actorUsername": null,
    "action": "auth.login",
    "metadata": {
      "provider": "password",
      "legacy": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "c2d01e54-5902-4f2e-b67b-b3ca74c014b0",
    "timestamp": "2026-07-01T13:44:38.281Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "project.create",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "name": "pagination-test",
      "framework": "static"
    },
    "ipAddress": "::1"
  },
  {
    "id": "d4a3c6b4-cc75-4284-a6de-025c91427f3f",
    "timestamp": "2026-07-01T13:44:38.423Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_1",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "b5004e08-28da-460b-b471-23a2a97ade8b",
    "timestamp": "2026-07-01T13:44:38.480Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_2",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "071b6f5f-8862-48fd-b466-1c7676ac2ea7",
    "timestamp": "2026-07-01T13:44:38.531Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_3",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "94ebd242-3a67-4e0a-84cd-7799f85f36cb",
    "timestamp": "2026-07-01T13:44:38.586Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_4",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "243992b7-40f7-47bc-a0ac-48d14138d305",
    "timestamp": "2026-07-01T13:44:38.637Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_5",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "202bd3c1-f046-4b5c-bfa6-904af363d0ad",
    "timestamp": "2026-07-01T13:44:38.693Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_6",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "d08ad3d5-d725-4ab6-b9a3-31c944910337",
    "timestamp": "2026-07-01T13:44:38.745Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_7",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "f4c404d3-89ae-4048-90d4-3d4bf341b689",
    "timestamp": "2026-07-01T13:44:38.802Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_8",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "482ede67-f5d1-4a7b-8c68-3e0d81283ac7",
    "timestamp": "2026-07-01T13:44:38.859Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_9",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "8bddc0ae-469d-45d8-ae33-00875ed733b5",
    "timestamp": "2026-07-01T13:44:38.920Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_10",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "8976cc90-d589-424f-87e6-546db1f742d9",
    "timestamp": "2026-07-01T13:44:38.973Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_11",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "765204c3-0fcc-48e2-8f35-9674d4289662",
    "timestamp": "2026-07-01T13:44:39.032Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_12",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "c4d5f1e6-ee12-4b37-bc6a-430d4b1abf5f",
    "timestamp": "2026-07-01T13:44:39.095Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_13",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "564df426-4773-4843-80c9-1c732858950c",
    "timestamp": "2026-07-01T13:44:39.147Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_14",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "9ee21b88-bd5d-42a5-89ef-40bcfbc07aa8",
    "timestamp": "2026-07-01T13:44:39.203Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_15",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "5fe55030-4be2-453d-95a4-fbb762cf56cc",
    "timestamp": "2026-07-01T13:44:39.265Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_16",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "67747134-9171-438e-b78f-f5b111b349e5",
    "timestamp": "2026-07-01T13:44:39.336Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_17",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "f0391206-6b1d-4ea4-8ce6-3bc94a766272",
    "timestamp": "2026-07-01T13:44:39.413Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_18",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "9b66c665-caff-420b-a594-aae91adc06a5",
    "timestamp": "2026-07-01T13:44:39.484Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_19",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "e2f1c9d5-9d96-4818-a05d-4f72feb022a0",
    "timestamp": "2026-07-01T13:44:39.541Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_20",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "349a3167-b166-4769-9791-05ada95e6e0a",
    "timestamp": "2026-07-01T13:44:39.607Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_21",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "c1c1a1ff-ec7b-4b64-ab85-7e21b7e45589",
    "timestamp": "2026-07-01T13:44:39.673Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_22",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "1abbc18e-1638-4281-85b8-4d123c235b21",
    "timestamp": "2026-07-01T13:44:39.740Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_23",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "64c6c5f5-525a-4a66-a497-db8f44ce15af",
    "timestamp": "2026-07-01T13:44:39.801Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_24",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "2f626277-9d4a-403c-83bb-aea0b94bdf05",
    "timestamp": "2026-07-01T13:44:40.034Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_25",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "5ffd6a3c-0505-4d9d-8e48-18dc5c04e564",
    "timestamp": "2026-07-01T13:44:40.101Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_26",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "2aba4110-c83b-4bb8-9448-b3911fe43555",
    "timestamp": "2026-07-01T13:44:40.176Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_27",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "3348932f-bc11-4870-b65b-9f5ac8462719",
    "timestamp": "2026-07-01T13:44:40.237Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_28",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "d336d64e-2aa5-4383-b093-fc408876c67e",
    "timestamp": "2026-07-01T13:44:40.292Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_29",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "8e966479-b933-4cf6-82a6-7b6d480122ce",
    "timestamp": "2026-07-01T13:44:40.353Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_30",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "b40a6eb2-4679-46aa-bdf6-50f3133551c4",
    "timestamp": "2026-07-01T13:44:40.401Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_31",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "45a14861-af0a-4363-9a92-d6e200c9ff0b",
    "timestamp": "2026-07-01T13:44:40.450Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_32",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "082f997a-b6fd-4bf2-b9db-6c42790f96f8",
    "timestamp": "2026-07-01T13:44:40.498Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_33",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "6bae964b-109a-41c9-b6b0-6fb9b6c82da1",
    "timestamp": "2026-07-01T13:44:40.549Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_34",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "c4808d9c-da3a-497e-90c9-9e74fadcb059",
    "timestamp": "2026-07-01T13:44:40.595Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_35",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "3e04d39e-a0d9-4ebe-9fce-cd526a205839",
    "timestamp": "2026-07-01T13:44:40.643Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_36",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "6a038f33-b233-4f0a-b828-da990f12f112",
    "timestamp": "2026-07-01T13:44:40.692Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_37",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "135b18d8-4907-46e8-b062-cd4b0ab31317",
    "timestamp": "2026-07-01T13:44:40.741Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_38",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "c6956a2b-ab42-411e-b6ec-bd1f9c8e2f68",
    "timestamp": "2026-07-01T13:44:40.789Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_39",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "e4b53164-8ff3-4a9b-b955-fb0270da1c16",
    "timestamp": "2026-07-01T13:44:40.839Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_40",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "2a155d75-a03c-40d0-9c52-d9ccd1eef915",
    "timestamp": "2026-07-01T13:44:40.889Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_41",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "888a9c8f-4cc3-493d-aa06-211f5ea431f8",
    "timestamp": "2026-07-01T13:44:40.941Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_42",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "17824fd6-bca4-46cd-a00b-09681da1e699",
    "timestamp": "2026-07-01T13:44:40.997Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_43",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "08b64894-0988-4d40-afa2-e14d2c4c115a",
    "timestamp": "2026-07-01T13:44:41.051Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_44",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "c60d7a8b-2c2a-4538-8c77-a109a3211c12",
    "timestamp": "2026-07-01T13:44:41.104Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_45",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "8b1aea48-536a-4c49-99ca-51ca1096597b",
    "timestamp": "2026-07-01T13:44:41.158Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_46",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "b239b885-f256-451d-b3f2-60f2a9288a66",
    "timestamp": "2026-07-01T13:44:41.217Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_47",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "30af058a-134b-4e08-9b5c-020838de6d2a",
    "timestamp": "2026-07-01T13:44:41.275Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_48",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "c7cd36a5-4134-480a-80e8-0952eee85452",
    "timestamp": "2026-07-01T13:44:41.334Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_49",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "a2e639f3-e9f3-482a-8fb4-fab730b1e41f",
    "timestamp": "2026-07-01T13:44:41.385Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_50",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "2ddc38af-7423-4a56-bdca-7b34c152d9e4",
    "timestamp": "2026-07-01T13:44:41.433Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_51",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "3e2a0b2d-0803-4913-9b4c-640e64561def",
    "timestamp": "2026-07-01T13:44:41.486Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_52",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "cb117eea-cf44-4965-bc50-91d9dd6f51b8",
    "timestamp": "2026-07-01T13:44:41.537Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_53",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "93f2d5b5-f839-4cfe-9bd7-14345cea6ad3",
    "timestamp": "2026-07-01T13:44:41.588Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_54",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "6d22eef8-5e10-4345-86b9-e4c3aa537716",
    "timestamp": "2026-07-01T13:44:41.638Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_55",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "9e0a1ddd-f0bc-46fa-bfbd-61a973603055",
    "timestamp": "2026-07-01T13:44:41.700Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_56",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "33894b0a-cc2d-4ecf-837c-e532219c406d",
    "timestamp": "2026-07-01T13:44:41.752Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_57",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "ae3c3d55-1dbd-475b-9fea-3dbb65712a41",
    "timestamp": "2026-07-01T13:44:41.803Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_58",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "fc844306-0ba6-4ec2-82ab-6a28dfc4fe4f",
    "timestamp": "2026-07-01T13:44:41.853Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_59",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "b322cd63-d48d-4594-a632-dfeee0476c2f",
    "timestamp": "2026-07-01T13:44:41.904Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_60",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "33650782-d7e0-4f1f-b5c5-47cc6c0d0da3",
    "timestamp": "2026-07-01T13:44:41.960Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_61",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "430e7759-f95b-4b7c-aa73-e4eb172fce30",
    "timestamp": "2026-07-01T13:44:42.010Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_62",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "8f605a77-566f-4bd4-bb77-c48480875aec",
    "timestamp": "2026-07-01T13:44:42.065Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_63",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "f38442f5-0d65-4bbd-bb5d-6dfb78085bc5",
    "timestamp": "2026-07-01T13:44:42.117Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_64",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "2f92b413-e538-48f6-9fa4-311462094b2b",
    "timestamp": "2026-07-01T13:44:42.169Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_65",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "e7f25e5a-6f7b-4065-a1b7-7c08451b69e9",
    "timestamp": "2026-07-01T13:44:42.231Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_66",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "b7163f96-16df-42c2-9a34-7839e7dbc7b7",
    "timestamp": "2026-07-01T13:44:42.288Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_67",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "7073a874-433b-44e2-8952-ffa4ccf5d331",
    "timestamp": "2026-07-01T13:44:42.356Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_68",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "7eee7793-49ad-4b78-a224-819fd58e1c1b",
    "timestamp": "2026-07-01T13:44:42.412Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_69",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "c004815b-a6cb-4066-8083-ee99ef11e51d",
    "timestamp": "2026-07-01T13:44:42.468Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_70",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "f4090422-87fb-44cb-b889-271624b8bd8d",
    "timestamp": "2026-07-01T13:44:42.526Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_71",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "31b58f49-9958-4810-b48f-6052bef28c9e",
    "timestamp": "2026-07-01T13:44:42.614Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_72",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "f97f94c4-3f92-44b6-9a3e-3dde73b930d2",
    "timestamp": "2026-07-01T13:44:42.675Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_73",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "c56fcde8-8979-4e65-ae11-7dea7dc518c1",
    "timestamp": "2026-07-01T13:44:42.735Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_74",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "f914a5ea-0a77-4e7a-aa8b-a27d5951b7c7",
    "timestamp": "2026-07-01T13:44:42.797Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_75",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "b8aa89aa-10d6-43e8-b3f6-b9118f897eba",
    "timestamp": "2026-07-01T13:44:42.856Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_76",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "1670e587-50a1-4585-acab-86ceaf7da3de",
    "timestamp": "2026-07-01T13:44:42.916Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_77",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "9962aca2-6f93-41d7-a1a1-3d46f39a70ac",
    "timestamp": "2026-07-01T13:44:42.975Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_78",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "226cbfaa-1b45-43e9-a9b6-6061908fa640",
    "timestamp": "2026-07-01T13:44:43.033Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_79",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "ed02f173-981a-4467-83b2-5c844a58a387",
    "timestamp": "2026-07-01T13:44:43.096Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_80",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "724cabb5-8812-460e-ba15-f6b641a48f2c",
    "timestamp": "2026-07-01T13:44:43.151Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_81",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "c840d8cd-7860-4876-b50f-43474fffc18c",
    "timestamp": "2026-07-01T13:44:43.207Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_82",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "aab1891b-e1ce-427f-8119-9a779e02ee62",
    "timestamp": "2026-07-01T13:44:43.265Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_83",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "74b881c6-1e4c-4abb-a784-9b70a696005d",
    "timestamp": "2026-07-01T13:44:43.323Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_84",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "1198293f-3b29-46cf-9910-266b1f0f01dc",
    "timestamp": "2026-07-01T13:44:43.383Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_85",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "88a5aeb8-6db4-4c17-94ce-69911a98f734",
    "timestamp": "2026-07-01T13:44:43.447Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_86",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "b79ad7e9-ad67-4e77-b452-ce4e50044755",
    "timestamp": "2026-07-01T13:44:43.505Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_87",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "09cbe786-4ba1-4f56-91b1-5d93a345e2ff",
    "timestamp": "2026-07-01T13:44:43.564Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_88",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "a0afb428-b2e0-4200-bed3-b5c62d763fe9",
    "timestamp": "2026-07-01T13:44:43.621Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_89",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "64c7c98f-9f13-4ae1-be85-25585205cdb9",
    "timestamp": "2026-07-01T13:44:43.682Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_90",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "cfae0a88-fd6a-444a-9dc8-aad9514ec470",
    "timestamp": "2026-07-01T13:44:43.738Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_91",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "7ea05430-a27c-4c69-b589-d88bf5504973",
    "timestamp": "2026-07-01T13:44:43.798Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_92",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "7b2409d6-f7d3-4446-a672-977699fe72dd",
    "timestamp": "2026-07-01T13:44:43.857Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_93",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "fd4a6b32-25af-4ff3-80e9-bcbfff377539",
    "timestamp": "2026-07-01T13:44:43.913Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_94",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "128bfa85-45e0-4492-91d4-41598b8b54e6",
    "timestamp": "2026-07-01T13:44:43.982Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_95",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "ae771706-4666-4c01-a83e-436bdcac624b",
    "timestamp": "2026-07-01T13:44:44.042Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_96",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "1cf56eda-db82-4f3c-90aa-9ce256a44e37",
    "timestamp": "2026-07-01T13:44:44.102Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_97",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "82148b2b-400f-47a4-a1cb-8e12d32d873b",
    "timestamp": "2026-07-01T13:44:44.157Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_98",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "3e3c47fa-3755-40e3-9679-5a9517fc9739",
    "timestamp": "2026-07-01T13:44:44.214Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_99",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "543d78ab-ef6a-4697-8232-dc1432f87dc5",
    "timestamp": "2026-07-01T13:44:44.276Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_100",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "4a35655c-e3b3-49fb-bc74-003c8c3d1567",
    "timestamp": "2026-07-01T13:44:44.335Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_101",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "c3403c13-bf19-44db-bcc6-4c84652ef160",
    "timestamp": "2026-07-01T13:44:44.387Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_102",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "7c03e47f-a20a-4216-9726-7241f575a88e",
    "timestamp": "2026-07-01T13:44:44.439Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_103",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "44458f6c-1ed4-4cc6-9ae2-4d852df9db14",
    "timestamp": "2026-07-01T13:44:44.493Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_104",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "36db6c2d-0dde-42d3-809a-f59a345d5eec",
    "timestamp": "2026-07-01T13:44:44.546Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_105",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "dafd032f-7eeb-4ab6-821d-02ff9475982d",
    "timestamp": "2026-07-01T13:44:44.603Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_106",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "71f8c9b9-7311-4d14-976d-8da18dfbcc4b",
    "timestamp": "2026-07-01T13:44:44.656Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_107",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "9103653d-2a34-4ee5-84ac-80159a6fcbf8",
    "timestamp": "2026-07-01T13:44:44.711Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_108",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "791722b8-464e-4d34-b0cb-c6da6b42fde8",
    "timestamp": "2026-07-01T13:44:44.774Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_109",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "1a67898b-e180-4be0-805d-1a9ecfb573b0",
    "timestamp": "2026-07-01T13:44:44.836Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "env_var.set",
    "projectId": "f7641538-4c7e-4685-a393-afbe3b15dcc3",
    "metadata": {
      "keys": [
        {
          "key": "K_110",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "ab9c5106-0d67-4edb-ba23-d66a39e7db98",
    "timestamp": "2026-07-01T13:45:36.744Z",
    "actorUserId": null,
    "actorUsername": null,
    "action": "auth.login",
    "metadata": {
      "provider": "password",
      "legacy": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "0022553c-15a8-4196-a398-1c7ef6450f0f",
    "timestamp": "2026-07-01T13:46:57.436Z",
    "actorUserId": null,
    "actorUsername": null,
    "action": "auth.login",
    "metadata": {
      "provider": "password",
      "legacy": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "bf945eb1-364a-431a-a902-c1e954ef2c91",
    "timestamp": "2026-07-01T13:47:51.036Z",
    "actorUserId": null,
    "actorUsername": null,
    "action": "auth.login",
    "metadata": {
      "provider": "password",
      "legacy": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "32b06324-81f6-4181-b80e-baf4efaa6764",
    "timestamp": "2026-07-01T13:47:51.316Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "webhook.rotate_secret",
    "projectId": "b4a82c13-00f9-421d-b39f-88a2dc05463d",
    "ipAddress": "::1"
  },
  {
    "id": "5dca18ba-de71-48a2-b90c-721419f25c83",
    "timestamp": "2026-07-01T13:47:51.370Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "vcs_token.set",
    "projectId": "b4a82c13-00f9-421d-b39f-88a2dc05463d",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "::1"
  },
  {
    "id": "4e18ed14-f566-4596-90f0-c2fc234d3c9a",
    "timestamp": "2026-07-01T13:47:51.436Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "vcs_token.unset",
    "projectId": "b4a82c13-00f9-421d-b39f-88a2dc05463d",
    "ipAddress": "::1"
  },
  {
    "id": "ff032dd9-1d39-4802-accf-8847de5c8a31",
    "timestamp": "2026-07-01T13:47:51.500Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "notification.set",
    "projectId": "b4a82c13-00f9-421d-b39f-88a2dc05463d",
    "metadata": {
      "slackConfigured": true,
      "discordConfigured": false
    },
    "ipAddress": "::1"
  },
  {
    "id": "99f9a751-7361-4550-9615-90140ee236ad",
    "timestamp": "2026-07-01T13:47:51.562Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "notification.clear",
    "projectId": "b4a82c13-00f9-421d-b39f-88a2dc05463d",
    "ipAddress": "::1"
  },
  {
    "id": "7341c184-ec2a-4ff1-bd05-49dc21ea5a6c",
    "timestamp": "2026-07-01T13:48:09.515Z",
    "actorUserId": null,
    "actorUsername": null,
    "action": "auth.login",
    "metadata": {
      "provider": "password",
      "legacy": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "2593639e-f98a-4c60-833f-9e413ad9d675",
    "timestamp": "2026-07-01T13:48:09.794Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "domain.add",
    "projectId": "b4a82c13-00f9-421d-b39f-88a2dc05463d",
    "targetResourceId": "67ff8752-31c9-4930-8bc9-799f89c7a1a6",
    "metadata": {
      "hostname": "example.com"
    },
    "ipAddress": "::1"
  },
  {
    "id": "14799218-3374-427e-aa74-47b81d3a5853",
    "timestamp": "2026-07-01T13:48:10.065Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "domain.remove",
    "projectId": "b4a82c13-00f9-421d-b39f-88a2dc05463d",
    "targetResourceId": "67ff8752-31c9-4930-8bc9-799f89c7a1a6",
    "metadata": {
      "hostname": "example.com",
      "wasVerified": false
    },
    "ipAddress": "::1"
  },
  {
    "id": "698e97f1-cf0d-4ce8-be30-335fef975061",
    "timestamp": "2026-07-01T13:48:55.267Z",
    "actorUserId": null,
    "actorUsername": null,
    "action": "auth.login",
    "metadata": {
      "provider": "password",
      "legacy": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "4b7ed961-7b7c-4f95-b219-1758ed7d1263",
    "timestamp": "2026-07-01T13:49:21.529Z",
    "actorUserId": null,
    "actorUsername": null,
    "action": "auth.login",
    "metadata": {
      "provider": "password",
      "legacy": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "1a43057d-1b3d-42be-aace-0bec23c84746",
    "timestamp": "2026-07-01T13:49:21.638Z",
    "actorUserId": "legacy-admin",
    "actorUsername": "admin",
    "action": "project.create",
    "projectId": "bbc05d6c-97d8-487a-9a00-668560838b84",
    "metadata": {
      "name": "post-restore-test",
      "framework": "static"
    },
    "ipAddress": "::1"
  },
  {
    "id": "db40ba58-ad2d-4c5f-a1c8-8c1cd0356ede",
    "timestamp": "2026-07-01T14:32:17.398Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "::1"
  },
  {
    "id": "5283368d-b4dc-498e-9755-aaefa0f4d7a0",
    "timestamp": "2026-07-01T15:08:34.504Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "pat.create",
    "targetResourceId": "5e63b76a-3fca-4d53-a81d-96f94aaca638",
    "metadata": {
      "name": "ci-bot",
      "prefix": "e7yTQama",
      "scopes": [
        "read",
        "deploy"
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "1aa5f7b1-669f-43e8-b1f2-fdf248a76b1e",
    "timestamp": "2026-07-01T15:08:42.514Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "pat.create",
    "targetResourceId": "9b4dbd5b-8f2d-4d94-8a89-dd92912dbe67",
    "metadata": {
      "name": "auditor",
      "prefix": "s5OhCAlT",
      "scopes": [
        "read"
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "6d0fe9e7-516f-4889-8cac-d6862b5de1bb",
    "timestamp": "2026-07-01T15:08:42.800Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "pat.create",
    "targetResourceId": "14a4437f-63a3-456f-a03e-c241bcf7c818",
    "metadata": {
      "name": "config-bot",
      "prefix": "KNhfUbV2",
      "scopes": [
        "read",
        "write"
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "1df08891-8a48-421e-a0da-5123490af153",
    "timestamp": "2026-07-01T15:09:01.459Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "metadata": {
      "name": "scope-test",
      "framework": "static"
    },
    "ipAddress": "::1"
  },
  {
    "id": "10018679-3a76-475a-add9-0461930fb929",
    "timestamp": "2026-07-01T15:09:21.886Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "f47a3eee-d288-462f-b7fc-91562deef606",
    "metadata": {
      "name": "scope-test-2",
      "framework": "static"
    },
    "ipAddress": "::1"
  },
  {
    "id": "18eae78f-cb54-4d71-b286-e1a331672027",
    "timestamp": "2026-07-01T15:09:30.709Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "0ad2ece8-f8f3-4643-86bc-fd33cf79489c",
    "metadata": {
      "name": "scope-test-3",
      "framework": "static"
    },
    "ipAddress": "::1"
  },
  {
    "id": "50e7888a-9559-4f71-b8db-b932bf128913",
    "timestamp": "2026-07-01T15:09:40.506Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "env_var.set",
    "projectId": "0ad2ece8-f8f3-4643-86bc-fd33cf79489c",
    "metadata": {
      "keys": [
        {
          "key": "FOO",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "be60c6e3-f581-4981-a1f9-b87e0b567b41",
    "timestamp": "2026-07-01T15:10:35.483Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "pat.create",
    "targetResourceId": "0e549c32-9c00-4af3-9f77-a9159a6e74d6",
    "metadata": {
      "name": "ci-bot-2",
      "prefix": "09PaVf4f",
      "scopes": [
        "read",
        "deploy"
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "9615affe-be61-44a6-a621-cf4e222caec8",
    "timestamp": "2026-07-01T15:10:50.746Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "pat.create",
    "targetResourceId": "fa1b2b11-2a82-47ea-a74c-16c348a592d6",
    "metadata": {
      "name": "ephemeral",
      "prefix": "KVFIvXcp",
      "scopes": [
        "read"
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "118d9f8b-9dc8-44a6-acd6-501d7b35b1cc",
    "timestamp": "2026-07-01T15:10:50.852Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "env_var.set",
    "projectId": "0ad2ece8-f8f3-4643-86bc-fd33cf79489c",
    "metadata": {
      "keys": [
        {
          "key": "JWT_VAR",
          "scope": "runtime"
        }
      ]
    },
    "ipAddress": "::1"
  },
  {
    "id": "7cc8e9bb-9dce-48aa-9ae6-248df7f9898c",
    "timestamp": "2026-07-01T15:32:55.693Z",
    "actorUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "actorUsername": "idev-coder",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "::1"
  },
  {
    "id": "32a98c9b-2974-402e-a155-94bcec53a759",
    "timestamp": "2026-07-01T16:19:28.389Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "member.invite",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "targetResourceId": "35266169-67ea-426a-bf28-cea9c5b90e83",
    "metadata": {
      "inviteeUsername": "idev-coder",
      "role": "viewer"
    },
    "ipAddress": "::1"
  },
  {
    "id": "2fb8c9a8-7593-472a-b163-10bedce895e1",
    "timestamp": "2026-07-01T16:19:47.810Z",
    "actorUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "actorUsername": "idev-coder",
    "action": "member.accept",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetResourceId": "35266169-67ea-426a-bf28-cea9c5b90e83",
    "metadata": {
      "role": "viewer",
      "inviterUserId": "9d33fb31-b331-43c7-944c-a290bc57088f"
    },
    "ipAddress": "::1"
  },
  {
    "id": "4b633d6f-d92f-4ed8-8540-904fbd1bbd9c",
    "timestamp": "2026-07-01T16:20:23.955Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "member.role_change",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "metadata": {
      "from": "viewer",
      "to": "collaborator"
    },
    "ipAddress": "::1"
  },
  {
    "id": "72b60233-712b-4629-ad37-b4e8dc6dd362",
    "timestamp": "2026-07-01T16:20:33.808Z",
    "actorUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "actorUsername": "idev-coder",
    "action": "deployment.create",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetResourceId": "a90e4933-9965-4fdf-9eec-f3f824f5dda0",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "::1"
  },
  {
    "id": "26264438-1e0e-4912-b8dd-19430f374e49",
    "timestamp": "2026-07-01T16:20:33.885Z",
    "actorUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "actorUsername": "idev-coder",
    "action": "env_var.set",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "metadata": {
      "keys": []
    },
    "ipAddress": "::1"
  },
  {
    "id": "c667f557-5710-48bb-a329-99a78a6802d3",
    "timestamp": "2026-07-01T16:21:02.231Z",
    "actorUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "actorUsername": "idev-coder",
    "action": "member.remove",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "metadata": {
      "wasRole": "collaborator",
      "self": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "52900fca-08ba-46b4-ae9c-04e6fba8345a",
    "timestamp": "2026-07-01T16:21:02.315Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "member.invite",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "targetResourceId": "35266169-67ea-426a-bf28-cea9c5b90e83",
    "metadata": {
      "inviteeUsername": "idev-coder",
      "role": "viewer"
    },
    "ipAddress": "::1"
  },
  {
    "id": "71da0b9a-9dbe-4a28-af25-3d90e33686b5",
    "timestamp": "2026-07-01T16:21:02.404Z",
    "actorUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "actorUsername": "idev-coder",
    "action": "member.accept",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetResourceId": "35266169-67ea-426a-bf28-cea9c5b90e83",
    "metadata": {
      "role": "viewer",
      "inviterUserId": "9d33fb31-b331-43c7-944c-a290bc57088f"
    },
    "ipAddress": "::1"
  },
  {
    "id": "5edc2f5d-8491-454d-b6bd-7d3d5f2bf2d1",
    "timestamp": "2026-07-01T16:21:02.463Z",
    "actorUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "actorUsername": "idev-coder",
    "action": "member.remove",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "metadata": {
      "wasRole": "viewer",
      "self": true
    },
    "ipAddress": "::1"
  },
  {
    "id": "05bb4def-c8cf-4e0d-be41-1f2346b57b8b",
    "timestamp": "2026-07-01T16:21:21.467Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "member.invite",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "targetResourceId": "35266169-67ea-426a-bf28-cea9c5b90e83",
    "metadata": {
      "inviteeUsername": "idev-coder",
      "role": "viewer"
    },
    "ipAddress": "::1"
  },
  {
    "id": "71f42841-9f4f-4c12-abc0-f0a7ad77d6dc",
    "timestamp": "2026-07-01T16:21:35.729Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "member.invite",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "targetResourceId": "35266169-67ea-426a-bf28-cea9c5b90e83",
    "metadata": {
      "inviteeUsername": "idev-coder",
      "role": "viewer"
    },
    "ipAddress": "::1"
  },
  {
    "id": "54a55dd1-4643-450c-9398-2543110a93a0",
    "timestamp": "2026-07-01T16:21:35.839Z",
    "actorUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "actorUsername": "idev-coder",
    "action": "member.accept",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetResourceId": "35266169-67ea-426a-bf28-cea9c5b90e83",
    "metadata": {
      "role": "viewer",
      "inviterUserId": "9d33fb31-b331-43c7-944c-a290bc57088f"
    },
    "ipAddress": "::1"
  },
  {
    "id": "9cf31fbe-cf20-4fe7-8a07-979769518482",
    "timestamp": "2026-07-01T16:22:14.191Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "member.remove",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetUserId": "7585b7e1-80a6-40a2-9722-ddfadd2f15fd",
    "metadata": {
      "wasRole": "viewer",
      "self": false
    },
    "ipAddress": "::1"
  },
  {
    "id": "99ba1c49-e9bf-49ee-82cd-56c30ae32950",
    "timestamp": "2026-07-01T16:24:34.235Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "::1"
  },
  {
    "id": "182f144d-cd92-4124-b7a4-b6768b84e114",
    "timestamp": "2026-07-01T17:27:59.659Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "github.connect_repos",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "::1"
  },
  {
    "id": "16b0fffe-782a-462e-baef-4fd1f26240f7",
    "timestamp": "2026-07-01T17:41:00.788Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "988a95ca-52ae-4a2f-a6a4-9efbcac9d163",
    "metadata": {
      "name": "ro-play",
      "framework": "static"
    },
    "ipAddress": "::1"
  },
  {
    "id": "700d198d-a62f-4ede-96f0-cab2f4b8bda7",
    "timestamp": "2026-07-01T17:41:10.372Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "988a95ca-52ae-4a2f-a6a4-9efbcac9d163",
    "targetResourceId": "f22bd748-ae25-4a3e-95b5-7a35e5c64cf5",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "::1"
  },
  {
    "id": "767fd592-09c1-43d7-87e9-dc44c9f663b4",
    "timestamp": "2026-07-01T17:44:54.958Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetResourceId": "c4369643-dbbc-4608-86cf-0610eb461395",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "::1"
  },
  {
    "id": "d60a6fd8-ca83-446a-a4b0-9a6ec048635e",
    "timestamp": "2026-07-01T17:45:24.961Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "f47a3eee-d288-462f-b7fc-91562deef606",
    "targetResourceId": "b308e868-cac5-45e0-98bb-8ced8d593962",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "::1"
  },
  {
    "id": "773b37d4-6692-4b09-bd6b-5ffae8b106ee",
    "timestamp": "2026-07-01T17:45:42.377Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.retry",
    "projectId": "f47a3eee-d288-462f-b7fc-91562deef606",
    "targetResourceId": "43987b02-ce38-4009-85d8-dd6f53014a40",
    "metadata": {
      "retriedFrom": "b308e868-cac5-45e0-98bb-8ced8d593962",
      "kind": "main",
      "sha": "HEAD"
    },
    "ipAddress": "::1"
  },
  {
    "id": "b9c7d029-9c9d-4f63-bf11-a404b46088be",
    "timestamp": "2026-07-01T17:53:07.306Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.retry",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetResourceId": "9d4cb4b1-3562-49f3-af52-5597d05607fb",
    "metadata": {
      "retriedFrom": "c4369643-dbbc-4608-86cf-0610eb461395",
      "kind": "main",
      "sha": "HEAD"
    },
    "ipAddress": "::1"
  },
  {
    "id": "78a79b6c-202b-4c4a-9925-963b4b18c4eb",
    "timestamp": "2026-07-01T17:53:30.073Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "0ad2ece8-f8f3-4643-86bc-fd33cf79489c",
    "targetResourceId": "d7636db4-c851-4338-8536-512d70dd50ab",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "::1"
  },
  {
    "id": "3a682be2-32ab-4f19-ae8d-efd426a36269",
    "timestamp": "2026-07-01T17:57:05.816Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.update",
    "projectId": "988a95ca-52ae-4a2f-a6a4-9efbcac9d163",
    "metadata": {
      "fieldsChanged": [
        "name",
        "framework",
        "branch",
        "repo"
      ],
      "from": {
        "name": "ro-play",
        "framework": "static",
        "branch": "main",
        "repo": "n-devs/ro-play"
      },
      "to": {
        "name": "ro-play",
        "framework": "vite",
        "branch": "main",
        "repo": "n-devs/ro-play"
      }
    },
    "ipAddress": "::1"
  },
  {
    "id": "8f04c2d3-7de4-40f4-9d1a-23ff959d1c93",
    "timestamp": "2026-07-01T17:57:16.624Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "988a95ca-52ae-4a2f-a6a4-9efbcac9d163",
    "targetResourceId": "286b0e92-5be0-4f99-a5de-44e433854a23",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "::1"
  },
  {
    "id": "3ebb8946-071a-47de-ac76-a6daa36f1f72",
    "timestamp": "2026-07-03T21:17:55.843Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "github.disconnect_repos",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "::1"
  },
  {
    "id": "1531a427-33e2-4d2e-a710-2e745c00e1ab",
    "timestamp": "2026-07-03T21:18:04.088Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "github.connect_repos",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "::1"
  },
  {
    "id": "3b1b1c92-04bc-48b3-8159-4379f5db7800",
    "timestamp": "2026-07-03T22:19:39.135Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "46b20476-6723-4d5b-bf13-6a953714d0bf",
    "metadata": {
      "name": "elit",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 6819274
    },
    "ipAddress": "::1"
  },
  {
    "id": "8523ec9d-b459-428b-b9df-33073dd7efc2",
    "timestamp": "2026-07-03T22:20:22.670Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "46b20476-6723-4d5b-bf13-6a953714d0bf",
    "metadata": {
      "name": "elit",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "certsDeleted": 0
    },
    "ipAddress": "::1"
  },
  {
    "id": "068f276d-2ea1-4c24-baa7-647042e13af4",
    "timestamp": "2026-07-03T22:29:26.706Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "f2553f41-45fa-4738-9758-d922eb3749f1",
    "metadata": {
      "name": "elit",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 6819274
    },
    "ipAddress": "::1"
  },
  {
    "id": "5c6b3cac-298f-4f53-a687-4bd4244b4e50",
    "timestamp": "2026-07-03T22:30:00.495Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "f2553f41-45fa-4738-9758-d922eb3749f1",
    "metadata": {
      "name": "elit",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "certsDeleted": 0
    },
    "ipAddress": "::1"
  },
  {
    "id": "196f9a1e-54d4-47ff-8f31-9e1ee4b30ed0",
    "timestamp": "2026-07-03T22:30:53.349Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "bca02081-8a6b-4b67-a379-d1fbb9d73cb6",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 884426
    },
    "ipAddress": "::1"
  },
  {
    "id": "b8ec0b32-fb36-4b28-ac41-478b4072a83c",
    "timestamp": "2026-07-03T22:32:08.654Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "bca02081-8a6b-4b67-a379-d1fbb9d73cb6",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "certsDeleted": 0
    },
    "ipAddress": "::1"
  },
  {
    "id": "f6d1ff01-98b1-49ad-8e7c-f03c8477606f",
    "timestamp": "2026-07-03T22:32:16.196Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "9d96a0a4-0110-41c0-995b-f7a8c4e439c3",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 884426
    },
    "ipAddress": "::1"
  },
  {
    "id": "9c605caa-4797-4f66-a890-d14d04fec15b",
    "timestamp": "2026-07-03T22:38:15.780Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "9d96a0a4-0110-41c0-995b-f7a8c4e439c3",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "certsDeleted": 0
    },
    "ipAddress": "::1"
  },
  {
    "id": "a8f4f15f-8618-4526-8ae9-3726f8382519",
    "timestamp": "2026-07-03T22:38:22.117Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "60db8005-0517-4c5e-93cf-f20f9aded030",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 884426
    },
    "ipAddress": "::1"
  },
  {
    "id": "3cbadf40-523a-484c-9ee8-dd788ee4b274",
    "timestamp": "2026-07-03T22:42:55.147Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "60db8005-0517-4c5e-93cf-f20f9aded030",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "certsDeleted": 0
    },
    "ipAddress": "::1"
  },
  {
    "id": "acdca490-b312-4957-8f2a-776ae11ace07",
    "timestamp": "2026-07-03T22:43:05.419Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "4b46ef62-f6ea-4e65-833e-fb909916fa53",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 884426
    },
    "ipAddress": "::1"
  },
  {
    "id": "7e4dc450-7261-4348-ae4c-5eb856f9a806",
    "timestamp": "2026-07-03T22:56:22.295Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.retry",
    "projectId": "4b46ef62-f6ea-4e65-833e-fb909916fa53",
    "targetResourceId": "e15a2fce-64c4-42a0-8e59-5ba0865e05e2",
    "metadata": {
      "retriedFrom": "a9922315-9bfd-492d-8554-acfb3136eeb6",
      "kind": "main",
      "sha": "zip-2026-07-03T22:43:05.414Z"
    },
    "ipAddress": "::1"
  },
  {
    "id": "1419e56f-25f1-4650-a2f0-11c991366a1a",
    "timestamp": "2026-07-04T07:00:53.698Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "4b46ef62-f6ea-4e65-833e-fb909916fa53",
    "targetResourceId": "1ca4e1f4-537d-49a4-a5c3-087f9bf7ec82",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "afd7bfc5-3d9c-448a-9f7e-d28e0e2252ae",
    "timestamp": "2026-07-04T07:12:01.053Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "4b46ef62-f6ea-4e65-833e-fb909916fa53",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 3,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 3,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "c0b38080-aeb0-47a4-85b4-4a30a605352d",
    "timestamp": "2026-07-04T07:21:28.771Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "6d484343-5441-460a-be1e-629444a1090c",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 498275
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "a7fa35f6-3229-4eb6-96d9-eee0dbb55eca",
    "timestamp": "2026-07-04T07:30:15.090Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "6d484343-5441-460a-be1e-629444a1090c",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 1,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "5f01703b-7aab-417d-b666-6a291ac043b9",
    "timestamp": "2026-07-04T07:30:22.881Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "f290766d-62cd-4f28-8ba6-bd17dbd666c2",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 498275
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "3532e683-7f32-4fa2-9fc4-84969f86b7c6",
    "timestamp": "2026-07-04T07:40:06.930Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "f290766d-62cd-4f28-8ba6-bd17dbd666c2",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 1,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "8b16c3e9-383e-4581-a22f-39d20812de96",
    "timestamp": "2026-07-04T07:40:13.318Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "4d57301b-2fb0-475e-b42e-6e8f94a446c3",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 498275
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "08b379f0-a739-499b-884a-2360c747dea7",
    "timestamp": "2026-07-04T10:06:10.414Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "4d57301b-2fb0-475e-b42e-6e8f94a446c3",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "264aecf0-8bba-4b92-b03c-03b77c077635",
    "timestamp": "2026-07-04T10:06:19.550Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "90e89383-c76c-4fb4-889c-b4870431961f",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 505573
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "b2a60780-6fbd-4899-a047-2d97babfa292",
    "timestamp": "2026-07-04T10:13:39.526Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "90e89383-c76c-4fb4-889c-b4870431961f",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "a304a915-a523-4991-bd8a-c6f6ad9e61a0",
    "timestamp": "2026-07-04T10:13:52.083Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "5998231a-ba84-4dbf-883c-fa22ae0a9cdb",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 505573
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "54735a04-333c-4fe8-a2b3-c1f058976555",
    "timestamp": "2026-07-04T10:28:27.566Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "targetResourceId": "850e49b9-40ff-4fb1-9a65-dee64a29b5c5",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "9fdc352b-3bb7-40d2-a03b-f6385bb5c2a5",
    "timestamp": "2026-07-04T10:29:02.945Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "b9baef1b-5c2a-45bc-b9ee-d7629accf71a",
    "metadata": {
      "name": "scope-test",
      "deploymentsRemoved": 4,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 4,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "1575c57a-8445-4303-b640-20cc0b760854",
    "timestamp": "2026-07-04T10:29:10.875Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "ff220139-2b1c-4d55-881c-24e153f47068",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 505573
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "8ec61af8-9f5a-470b-bba6-5f7c2af48a3b",
    "timestamp": "2026-07-04T10:33:32.480Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "ff220139-2b1c-4d55-881c-24e153f47068",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "4e4a9432-4fc0-4875-a377-d5b72e893e9d",
    "timestamp": "2026-07-04T10:33:39.203Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "91ca0a96-5c4f-43bc-be1d-44e7b2730735",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 505573
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "254f76dd-fe30-49cf-96b4-fbc6aebc8454",
    "timestamp": "2026-07-04T10:41:26.277Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.retry",
    "projectId": "91ca0a96-5c4f-43bc-be1d-44e7b2730735",
    "targetResourceId": "f03ecaf7-c4be-47da-8259-8edc68ebb66e",
    "metadata": {
      "retriedFrom": "a5e50718-061a-4075-bc5c-b29192a4138e",
      "kind": "main",
      "sha": "zip-2026-07-04T10:33:39.197Z"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "f88367ec-6d4c-430a-b032-f67b9dca4d62",
    "timestamp": "2026-07-04T10:48:47.093Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.retry",
    "projectId": "91ca0a96-5c4f-43bc-be1d-44e7b2730735",
    "targetResourceId": "57150c5e-f182-46f1-9fb1-76ad04e21e33",
    "metadata": {
      "retriedFrom": "f03ecaf7-c4be-47da-8259-8edc68ebb66e",
      "kind": "main",
      "sha": "zip-2026-07-04T10:33:39.197Z"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "101c1200-7a1b-4fc5-a02d-f45e25147672",
    "timestamp": "2026-07-04T10:50:09.144Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.retry",
    "projectId": "91ca0a96-5c4f-43bc-be1d-44e7b2730735",
    "targetResourceId": "b640e1d7-049c-4cac-a6e4-50112a8b84c8",
    "metadata": {
      "retriedFrom": "57150c5e-f182-46f1-9fb1-76ad04e21e33",
      "kind": "main",
      "sha": "zip"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "d0a0e758-f3d9-4d64-ae50-add1b7980a21",
    "timestamp": "2026-07-04T10:55:09.268Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.cancel",
    "projectId": "91ca0a96-5c4f-43bc-be1d-44e7b2730735",
    "targetResourceId": "b640e1d7-049c-4cac-a6e4-50112a8b84c8",
    "metadata": {
      "fromStatus": "deploying"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "ff6f5f6e-6a64-41a5-a1b8-f308a6c66222",
    "timestamp": "2026-07-04T10:55:17.362Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.retry",
    "projectId": "91ca0a96-5c4f-43bc-be1d-44e7b2730735",
    "targetResourceId": "9e0e5d88-dbf4-4b1c-84dd-b1d74326c22e",
    "metadata": {
      "retriedFrom": "b640e1d7-049c-4cac-a6e4-50112a8b84c8",
      "kind": "main",
      "sha": "zip"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "e445904b-6be4-4e33-8731-a007b6df923a",
    "timestamp": "2026-07-04T10:57:25.259Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.cancel",
    "projectId": "91ca0a96-5c4f-43bc-be1d-44e7b2730735",
    "targetResourceId": "9e0e5d88-dbf4-4b1c-84dd-b1d74326c22e",
    "metadata": {
      "fromStatus": "deploying"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "9bc0dfa0-4acf-48c9-8bbf-ade35df68117",
    "timestamp": "2026-07-04T10:57:32.349Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.retry",
    "projectId": "91ca0a96-5c4f-43bc-be1d-44e7b2730735",
    "targetResourceId": "1bfe38b4-ff19-4206-9809-00d8ca4104ac",
    "metadata": {
      "retriedFrom": "9e0e5d88-dbf4-4b1c-84dd-b1d74326c22e",
      "kind": "main",
      "sha": "zip"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "f773c721-1817-4881-a42f-aa5a4eebeb48",
    "timestamp": "2026-07-04T11:00:16.217Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "91ca0a96-5c4f-43bc-be1d-44e7b2730735",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 6,
      "domainsRemoved": 0,
      "k8sTornDown": 4,
      "jobsDeleted": 6,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "91a61c66-014d-46ec-b0d5-ee1ed742b81c",
    "timestamp": "2026-07-04T11:00:23.576Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "7f77a605-622e-461d-bffb-d350d9835c30",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 505573
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "62ede713-6edb-4d6b-aa23-9103b3789ee4",
    "timestamp": "2026-07-04T12:04:10.054Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "5d394c8a-53ca-4359-aba7-77c0294cb249",
    "timestamp": "2026-07-04T12:04:27.591Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "b9774370-2782-4190-9b5f-d532d4a1a2ce",
    "timestamp": "2026-07-04T12:06:06.185Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "58cfcb23-e3d7-450f-98a0-ccb05dca80a6",
    "timestamp": "2026-07-04T12:07:48.651Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "8783e704-a16c-405a-b8ce-56f829e5857c",
    "timestamp": "2026-07-04T12:09:13.924Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "851b5317-1fe5-4eb9-849b-892e5b4aed12",
    "timestamp": "2026-07-04T12:13:13.174Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "7f77a605-622e-461d-bffb-d350d9835c30",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "f5b4e182-29f2-487e-ac43-912aee6640ae",
    "timestamp": "2026-07-04T12:13:22.728Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "31c49d6f-6a45-4b3f-ae11-b057f43984de",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 505573
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "2df578bc-a68b-4e03-8884-7ca0d127c8bd",
    "timestamp": "2026-07-04T15:24:18.152Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/d-osc/quotation-starter.git",
      "defaultBranch": "main",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "5fcfc787-76bb-49c2-9e1c-fad55f5c7776",
    "timestamp": "2026-07-04T15:24:38.499Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "1b0d82d7-2ae3-4ee6-982d-4353d0b7cd53",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "scriptsCount": 20,
      "startScript": "preview",
      "buildScript": "build",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "7cffd869-fb44-438e-9bac-2a5df494a999",
    "timestamp": "2026-07-04T15:24:43.065Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.update",
    "projectId": "1b0d82d7-2ae3-4ee6-982d-4353d0b7cd53",
    "metadata": {
      "fieldsChanged": [],
      "scriptCount": 20,
      "startScript": "preview",
      "buildScript": "build",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "3c3f53c5-8e04-4a97-b6b5-f95d7ab16e53",
    "timestamp": "2026-07-04T15:24:53.095Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "1b0d82d7-2ae3-4ee6-982d-4353d0b7cd53",
    "targetResourceId": "23f6999b-0416-4b6d-82f4-cc52e89c2216",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "3ee0836c-48c6-424f-aaed-319dec908232",
    "timestamp": "2026-07-04T16:15:06.477Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "3345eef5-adc7-41ca-adf5-0eb59327e704",
    "metadata": {
      "name": "devOS",
      "framework": "auto"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "1be3c632-6ca5-4a9e-b919-dcb1c4a95ae9",
    "timestamp": "2026-07-04T16:17:29.555Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "969f9d53-7e82-4931-b6c9-d7b3f10b084a",
    "metadata": {
      "name": "my-memo",
      "framework": "auto"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "22892319-3eeb-42e9-a32f-c3f8ec397893",
    "timestamp": "2026-07-04T16:30:27.615Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "849dbd2c-dc8a-44b5-b817-2dfbebb053c7",
    "timestamp": "2026-07-04T16:30:31.821Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "162adbd4-1f7d-400d-84a0-e56369807e52",
    "timestamp": "2026-07-04T16:30:41.207Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "ff01fbb8-96f8-461b-9cd1-f0a0b78fcf71",
    "timestamp": "2026-07-04T16:32:23.480Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "1a1fda6f-be41-4fe3-b619-d2084492f107",
    "timestamp": "2026-07-04T16:32:35.015Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/vscode-copilot-chat.git",
      "defaultBranch": "main",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "81a25afe-bd2d-4b97-8fde-29dc74012d60",
    "timestamp": "2026-07-04T16:48:19.178Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "d7ef713d-4ea6-4878-92e8-331d345d37db",
    "timestamp": "2026-07-04T16:48:37.242Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "10f869c7-0842-4b1a-ad4b-8695f7d30214",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "5d422892-f1f5-46a9-a2e3-1fbe1133ff16",
    "timestamp": "2026-07-04T16:48:44.409Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "10f869c7-0842-4b1a-ad4b-8695f7d30214",
    "targetResourceId": "65d2de59-324e-4d1b-992a-48dc4a618a5a",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "ccdb323d-103e-4d2a-af8b-477b823c276d",
    "timestamp": "2026-07-04T17:02:58.827Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "f47a3eee-d288-462f-b7fc-91562deef606",
    "metadata": {
      "name": "scope-test-2",
      "deploymentsRemoved": 2,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 2,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "800a6723-411b-4b76-98bb-b054109d0cc0",
    "timestamp": "2026-07-04T17:03:01.787Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "0ad2ece8-f8f3-4643-86bc-fd33cf79489c",
    "metadata": {
      "name": "scope-test-3",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 1,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "ad0aebf3-aaed-46ae-942f-3f832697e316",
    "timestamp": "2026-07-04T17:03:04.972Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "988a95ca-52ae-4a2f-a6a4-9efbcac9d163",
    "metadata": {
      "name": "ro-play",
      "deploymentsRemoved": 2,
      "domainsRemoved": 0,
      "k8sTornDown": 1,
      "jobsDeleted": 2,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "9ba3b997-fb49-4e9b-81b4-f9490eaf7c86",
    "timestamp": "2026-07-04T17:03:07.635Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "5998231a-ba84-4dbf-883c-fa22ae0a9cdb",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "6b5dd14e-2f44-4cc1-92eb-29652056719f",
    "timestamp": "2026-07-04T17:03:10.658Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "31c49d6f-6a45-4b3f-ae11-b057f43984de",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "5ec6d083-f4ce-4400-9a64-040693439e6a",
    "timestamp": "2026-07-04T17:03:13.161Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "1b0d82d7-2ae3-4ee6-982d-4353d0b7cd53",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "357cc565-3e00-46b1-846a-7accaf013ded",
    "timestamp": "2026-07-04T17:03:15.741Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "3345eef5-adc7-41ca-adf5-0eb59327e704",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 0,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "5698d200-f99a-4649-9f7b-cdd3f2ff6c00",
    "timestamp": "2026-07-04T17:03:18.245Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "969f9d53-7e82-4931-b6c9-d7b3f10b084a",
    "metadata": {
      "name": "my-memo",
      "deploymentsRemoved": 0,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "9be57528-8fd3-49bb-9283-354f3f0c5c93",
    "timestamp": "2026-07-04T17:03:21.309Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "10f869c7-0842-4b1a-ad4b-8695f7d30214",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "24565f63-892d-421e-a3e0-0820856e5d75",
    "timestamp": "2026-07-05T03:46:27.240Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "6ade4442-49c4-4944-8691-ab5df891789e",
    "timestamp": "2026-07-05T03:48:07.667Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "34353d4c-dde9-4bc9-b906-8fedbaaaf8cd",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "3378832d-f451-42fd-aaf5-48f330dd0474",
    "timestamp": "2026-07-05T03:48:12.208Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "34353d4c-dde9-4bc9-b906-8fedbaaaf8cd",
    "targetResourceId": "24703000-49cd-447f-8bf7-587bf4e3c62b",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "92958c94-52a6-412b-ba5b-c2382d42346a",
    "timestamp": "2026-07-05T04:15:19.790Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "09578b9e-9fb9-43e9-99af-e854458d0c62",
    "metadata": {
      "name": "quotation-starter",
      "framework": "auto",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 505573
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "e28a32ad-195b-400c-8d2b-b47b9cb7216e",
    "timestamp": "2026-07-05T05:07:14.397Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.update",
    "projectId": "09578b9e-9fb9-43e9-99af-e854458d0c62",
    "metadata": {
      "fieldsChanged": [
        "zipUploadedAt",
        "zipStripPrefix",
        "detectedScripts",
        "startScript",
        "buildScript"
      ],
      "zipBytes": 505573,
      "sourceKind": "zip"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "efdc552b-0ab5-409e-8dac-bdb6ff76ddf6",
    "timestamp": "2026-07-05T05:34:07.623Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "webhook.provision",
    "projectId": "34353d4c-dde9-4bc9-b906-8fedbaaaf8cd",
    "metadata": {
      "githubHookId": 649510330,
      "url": "https://persistent-suburban-ash-coverage.trycloudflare.com/api/projects/34353d4c-dde9-4bc9-b906-8fedbaaaf8cd/webhook"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "27e5305d-c715-4277-8c21-6246e7212516",
    "timestamp": "2026-07-05T05:34:19.160Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "webhook.provision",
    "projectId": "34353d4c-dde9-4bc9-b906-8fedbaaaf8cd",
    "metadata": {
      "deduped": true,
      "githubHookId": 649510330,
      "url": "https://persistent-suburban-ash-coverage.trycloudflare.com/api/projects/34353d4c-dde9-4bc9-b906-8fedbaaaf8cd/webhook"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "d94c42f7-5254-47c6-a6af-80e6f3b54cbd",
    "timestamp": "2026-07-05T05:39:08.998Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "f7ceb39c-6fc3-43ef-9ae5-f9bebf213e51",
    "timestamp": "2026-07-05T05:39:13.703Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "8df87914-7bdc-4555-9110-901af956fa93",
    "metadata": {
      "name": "devos",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "814ad70f-ab51-454a-b621-b6dd7ab8baee",
    "timestamp": "2026-07-05T05:39:45.655Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "8df87914-7bdc-4555-9110-901af956fa93",
    "targetResourceId": "163534a9-6013-441a-a520-b614d04e4896",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "02415267-cccf-450f-9047-9369425a5c93",
    "timestamp": "2026-07-05T06:12:26.967Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "34353d4c-dde9-4bc9-b906-8fedbaaaf8cd",
    "targetResourceId": "05c02dce-a81e-42dc-bf64-375b8c031718",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "95483a30-6eb6-4182-8c0e-5547cd96e8ab",
    "timestamp": "2026-07-05T06:14:27.841Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "34353d4c-dde9-4bc9-b906-8fedbaaaf8cd",
    "targetResourceId": "087fe643-e3d5-4604-a359-554adeccc44e",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "9f55b76d-e093-4c3a-9ebb-6495430705d7",
    "timestamp": "2026-07-05T06:40:59.238Z",
    "actorUserId": "system",
    "actorUsername": "system",
    "action": "webhook.delivery_unsigned",
    "projectId": "8df87914-7bdc-4555-9110-901af956fa93",
    "metadata": {
      "reason": "unsigned (custom provider)"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "d9ecee60-5d8f-4825-870d-42708222d2eb",
    "timestamp": "2026-07-05T06:41:09.592Z",
    "actorUserId": "system",
    "actorUsername": "system",
    "action": "webhook.delivery_unsigned",
    "projectId": "8df87914-7bdc-4555-9110-901af956fa93",
    "metadata": {
      "reason": "unsigned (custom provider)"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "7c9e1bbc-a08e-46fd-b860-871eb3c6b8f3",
    "timestamp": "2026-07-05T06:54:43.825Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "webhook.provision",
    "projectId": "8df87914-7bdc-4555-9110-901af956fa93",
    "metadata": {
      "githubHookId": 649530323,
      "url": "https://phenomenon-things-legitimate-location.trycloudflare.com/api/projects/8df87914-7bdc-4555-9110-901af956fa93/webhook"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "1548489a-bb23-4661-91aa-130617057017",
    "timestamp": "2026-07-05T07:54:24.152Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "09578b9e-9fb9-43e9-99af-e854458d0c62",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 2,
      "domainsRemoved": 0,
      "k8sTornDown": 2,
      "jobsDeleted": 2,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "7dd0e572-978a-4445-92b1-b47ac976dc4b",
    "timestamp": "2026-07-05T07:54:41.877Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "8df87914-7bdc-4555-9110-901af956fa93",
    "metadata": {
      "name": "devos",
      "deploymentsRemoved": 6,
      "domainsRemoved": 0,
      "k8sTornDown": 6,
      "jobsDeleted": 6,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "835e3ba2-ed7e-41d7-afad-74504d7e2c6b",
    "timestamp": "2026-07-05T07:54:45.556Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "34353d4c-dde9-4bc9-b906-8fedbaaaf8cd",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 9,
      "domainsRemoved": 0,
      "k8sTornDown": 9,
      "jobsDeleted": 9,
      "certsDeleted": 0
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "be9ca876-7728-4e67-9a31-9138c7975042",
    "timestamp": "2026-07-05T08:15:54.014Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "932da637-9724-4c77-9252-a1967d18c5cb",
    "timestamp": "2026-07-05T08:15:56.243Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "2f6cd97e-f729-4a82-b3f7-16dee08ffca7",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "b7906bd8-9489-46d0-91c9-c4a3aa490147",
    "timestamp": "2026-07-05T08:16:01.741Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "2f6cd97e-f729-4a82-b3f7-16dee08ffca7",
    "targetResourceId": "2102cf7a-f546-43ce-82e1-a081b65265b0",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "32c2f1e8-9e9b-4b13-9739-03c6f55c52ec",
    "timestamp": "2026-07-05T08:19:43.649Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "2f6cd97e-f729-4a82-b3f7-16dee08ffca7",
    "targetResourceId": "4a43b313-d1d8-47c3-b54c-2ba5c987f008",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "7a3514da-de1b-4968-b10b-44e7beec7554",
    "timestamp": "2026-07-05T08:20:51.182Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "2f6cd97e-f729-4a82-b3f7-16dee08ffca7",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 2,
      "domainsRemoved": 0,
      "k8sTornDown": 2,
      "jobsDeleted": 2,
      "certsDeleted": 0,
      "harborRepoDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "dd4fabfa-3f6b-40ab-87e3-be9e1d4da0c3",
    "timestamp": "2026-07-05T08:30:54.903Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "8f3dcd03-aed2-44a9-ad45-4894173ff02b",
    "timestamp": "2026-07-05T08:30:56.268Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "1243eb54-9158-4d13-89a4-b49affaaeb57",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "d8ed987a-4382-40bb-9416-953b064bc78c",
    "timestamp": "2026-07-05T08:30:59.571Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "1243eb54-9158-4d13-89a4-b49affaaeb57",
    "targetResourceId": "8da41540-892b-4792-926e-a68b077140c3",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "f6dc7bc0-0056-4854-b37f-8b98dde52c96",
    "timestamp": "2026-07-05T08:32:49.617Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "1243eb54-9158-4d13-89a4-b49affaaeb57",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "certsDeleted": 0,
      "harborRepoDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "f24938ec-e70d-41b1-a4d8-cd462b12d656",
    "timestamp": "2026-07-05T08:37:13.224Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "cc1c733d-371e-4b8f-bdc1-6c3528561724",
    "timestamp": "2026-07-05T08:37:14.588Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "721532a0-9d6a-4e1a-952a-a878d8bea21c",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "4df46532-2275-4651-b5e1-4a453ba980f1",
    "timestamp": "2026-07-05T08:37:19.561Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "721532a0-9d6a-4e1a-952a-a878d8bea21c",
    "targetResourceId": "e03624cc-5dc5-4b1e-802d-8fd963cb5fb2",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "e0e09a00-ff04-445b-a910-8d8c8e630615",
    "timestamp": "2026-07-05T08:38:59.504Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "721532a0-9d6a-4e1a-952a-a878d8bea21c",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 1,
      "domainsRemoved": 0,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "certsDeleted": 0,
      "harborRepoDeleted": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "00bba4bc-1c33-452a-90f9-9711fd357d1a",
    "timestamp": "2026-07-05T08:39:36.414Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "ed32c6a0-6066-4580-ae87-3fce05e38973",
    "timestamp": "2026-07-05T08:39:40.016Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "4c6c7ff4-b0e5-4832-92b6-45d2fb159de4",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "2c1b55ab-9373-4e08-849d-131a5fad7353",
    "timestamp": "2026-07-05T08:39:44.571Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "4c6c7ff4-b0e5-4832-92b6-45d2fb159de4",
    "targetResourceId": "c8f8810a-b2c2-4246-838c-07b5ced3067b",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "3f49a5e0-303f-4c03-8a10-14c3d65e33d7",
    "timestamp": "2026-07-05T10:06:29.883Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "4c6c7ff4-b0e5-4832-92b6-45d2fb159de4",
    "targetResourceId": "c8f8810a-b2c2-4246-838c-07b5ced3067b",
    "metadata": {
      "status": "ready",
      "kind": "main",
      "hadK8s": true,
      "hadJob": true,
      "hadImage": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "699e06b5-a68c-4645-b4e1-2d8e3a88e110",
    "timestamp": "2026-07-05T10:14:44.952Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "4c6c7ff4-b0e5-4832-92b6-45d2fb159de4",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 0,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "certsDeleted": 0,
      "harborRepoDeleted": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "184b7533-c369-46ee-acac-e43f503aed85",
    "timestamp": "2026-07-05T10:19:22.119Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "0be6fa32-922b-405b-a103-d4e1b385d61d",
    "timestamp": "2026-07-05T10:42:42.388Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "8a3145a2-2afa-4343-98d3-97e9352d7cde",
    "timestamp": "2026-07-05T10:54:34.859Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "fceefac0-0615-4472-8854-da79dfd87bd2",
    "timestamp": "2026-07-05T10:54:49.449Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "ab896714-ce81-4260-bf13-53f066e92f8c",
    "timestamp": "2026-07-05T11:04:08.970Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "ce5889a2-b0b9-4426-bab7-4ac904aa2e50",
    "timestamp": "2026-07-05T12:22:15.913Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "f4e3336e-5338-40e6-bff5-6bce12a5ee7c",
    "timestamp": "2026-07-05T12:52:24.231Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "dbc618d8-4849-4aee-bbfa-4bc1be52229e",
    "timestamp": "2026-07-05T13:33:14.995Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "gitlab.connect_repos",
    "metadata": {
      "provider": "gitlab"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "37d75a53-ba10-444c-bec6-b585bb33a47f",
    "timestamp": "2026-07-05T16:37:51.737Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "7f0068fc-2101-46d2-ad2b-5a809754cb32",
    "timestamp": "2026-07-05T16:38:15.168Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "github.connect_repos",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "241ebdcf-b5a3-453b-b961-d34a0f0449ec",
    "timestamp": "2026-07-05T16:38:26.093Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "21bfe4b7-031c-404b-9b3c-396222038340",
    "timestamp": "2026-07-05T16:38:28.144Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "5c093cda-b8f8-4f87-8d49-c4afba05a90e",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "d73e6c42-8f10-4a24-90a7-a63014dd2e13",
    "timestamp": "2026-07-05T17:06:18.607Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "5c093cda-b8f8-4f87-8d49-c4afba05a90e",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 0,
      "domainsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "certsDeleted": 0,
      "harborRepoDeleted": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "f8bea86c-30b8-4103-8879-44aab47b902d",
    "timestamp": "2026-07-05T17:06:27.400Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "5567bd4f-f1eb-457a-96b5-14c7d86a0262",
    "timestamp": "2026-07-05T17:06:29.032Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "260c7f8d-2f19-486b-9ee2-c98165f0d003",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "c3054b7c-fb12-463f-81de-4a38411fd658",
    "timestamp": "2026-07-05T17:47:21.635Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "260c7f8d-2f19-486b-9ee2-c98165f0d003",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "harborRepoDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "9670e31d-5908-4940-bbf9-7f2278061514",
    "timestamp": "2026-07-05T17:47:32.063Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "60f57dd3-1a65-4091-b02b-71eba86f1d57",
    "timestamp": "2026-07-05T17:47:34.813Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "986be428-33ec-4159-b4aa-5ef65100d349",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "74a94ab4-12f0-4d25-ae7a-9853e2b188b4",
    "timestamp": "2026-07-05T17:49:15.505Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "986be428-33ec-4159-b4aa-5ef65100d349",
    "targetResourceId": "96880775-baf8-4302-8750-2c97bac813e0",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "bd8b2176-60c6-43a8-b63e-bdf9c544ca67",
    "timestamp": "2026-07-05T18:06:26.248Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "986be428-33ec-4159-b4aa-5ef65100d349",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 1,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "harborRepoDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "744e38bf-478b-4331-a07d-4c99e18b5502",
    "timestamp": "2026-07-05T18:16:24.574Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "31e26c4d-e7ba-42e1-91b7-f395df1a2ee0",
    "timestamp": "2026-07-05T18:16:26.279Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "626b6511-19f8-49f8-a283-2f0e07685a98",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "a676a7ca-5af6-4ac4-a0f8-0c86a48c5321",
    "timestamp": "2026-07-05T18:17:14.514Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "626b6511-19f8-49f8-a283-2f0e07685a98",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "harborRepoDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "c6934f0e-9972-4ed1-99d0-55c1bbd71bd4",
    "timestamp": "2026-07-05T18:17:25.170Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "6b1a8ab1-24d3-4334-878c-0a6e7d248629",
    "timestamp": "2026-07-05T18:17:26.520Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "89c064f5-7d88-49c6-b5e5-10a9935fbc43",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "86fb2cf5-9f67-4b3e-983e-06014e596c39",
    "timestamp": "2026-07-05T18:34:28.101Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "89c064f5-7d88-49c6-b5e5-10a9935fbc43",
    "targetResourceId": "78baf48b-eaa8-4505-a560-e2ac766c792e",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "63b1e518-81fd-48af-8b06-ac3c56450124",
    "timestamp": "2026-07-05T18:50:40.720Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "89c064f5-7d88-49c6-b5e5-10a9935fbc43",
    "targetResourceId": "78baf48b-eaa8-4505-a560-e2ac766c792e",
    "metadata": {
      "status": "ready",
      "kind": "main",
      "hadK8s": true,
      "hadJob": true,
      "hadImage": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "ae296bfe-68b7-4163-984e-358b6a35f7f7",
    "timestamp": "2026-07-05T18:50:44.670Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "89c064f5-7d88-49c6-b5e5-10a9935fbc43",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "harborRepoDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "484d7d7c-f51b-41c4-9bda-81b24f23f338",
    "timestamp": "2026-07-05T18:50:53.923Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "262dcf32-a792-45d4-90fb-dfa1e458cab7",
    "timestamp": "2026-07-05T18:50:55.527Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "7731cbbe-8d25-45cc-8c39-eec30a823ac8",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "5264a8f5-cc99-45e0-a9e4-1113ae2387a3",
    "timestamp": "2026-07-05T19:48:04.711Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "7731cbbe-8d25-45cc-8c39-eec30a823ac8",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "harborRepoDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "f5291954-a9cb-4334-ba96-f2403516bcf7",
    "timestamp": "2026-07-05T19:48:18.205Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "e7a6ac23-49aa-4cd9-8b67-349de49f2ca4",
    "timestamp": "2026-07-05T19:48:20.425Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "92da8bb5-3527-4552-86b1-426e9ad38ffa",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "669fd3da-be72-43ae-869a-2b764bb32bd6",
    "timestamp": "2026-07-05T19:48:32.413Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "92da8bb5-3527-4552-86b1-426e9ad38ffa",
    "targetResourceId": "eb012384-20b4-45b2-9214-c6c6f4d76124",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "589eec00-5024-4e06-b2d4-e4dc12570b22",
    "timestamp": "2026-07-06T10:37:58.228Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "d98aa658-045e-473b-afc1-e30b871f1b4d",
    "metadata": {
      "name": "quotation-starter",
      "framework": "elit",
      "engine": "node",
      "sourceKind": "zip",
      "zipBytes": 505573
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "33f095ae-790c-4693-b0eb-ee8d35ff6110",
    "timestamp": "2026-07-06T13:12:25.135Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "d98aa658-045e-473b-afc1-e30b871f1b4d",
    "metadata": {
      "name": "quotation-starter",
      "deploymentsRemoved": 1,
      "k8sTornDown": 0,
      "jobsDeleted": 1,
      "harborRepoDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "24f083fc-d774-43d8-87fc-c17b5ddadf31",
    "timestamp": "2026-07-06T13:12:29.331Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "92da8bb5-3527-4552-86b1-426e9ad38ffa",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 1,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "harborRepoDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "668b2056-7ad9-40aa-a703-76adf66297fb",
    "timestamp": "2026-07-06T13:29:24.895Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "cb0b71d2-9f53-4ebb-9fbe-63981ff25a46",
    "timestamp": "2026-07-06T13:29:26.715Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "cc45700e-414b-4519-9aeb-5482603c293b",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "8f950785-b3b0-47db-ac7f-8603f55247db",
    "timestamp": "2026-07-06T13:30:14.058Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "cc45700e-414b-4519-9aeb-5482603c293b",
    "targetResourceId": "0038e0f7-efc3-4733-ba6c-358256d6e768",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "e69b199f-4844-416f-a077-2d9a89888eee",
    "timestamp": "2026-07-06T13:33:53.191Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "cc45700e-414b-4519-9aeb-5482603c293b",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 1,
      "k8sTornDown": 1,
      "jobsDeleted": 1,
      "harborRepoDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "121a0c69-0667-4101-96e5-9c9e481ad965",
    "timestamp": "2026-07-06T14:01:09.478Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "ba28ef94-afa1-4029-bed0-fa9857ffcfd0",
    "timestamp": "2026-07-06T14:01:11.043Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "f6639d8c-27e7-41c9-a00e-4e606df7ea62",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "91a8fa98-4b30-485e-9ce1-0233d5c13aa1",
    "timestamp": "2026-07-06T14:01:18.937Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "f6639d8c-27e7-41c9-a00e-4e606df7ea62",
    "targetResourceId": "ef5a6731-7f63-45aa-94fe-2c7cf4a83a70",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "4743b7c4-f880-4200-b7e8-d6e4b8b247b9",
    "timestamp": "2026-07-06T14:02:30.410Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "f6639d8c-27e7-41c9-a00e-4e606df7ea62",
    "targetResourceId": "ef5a6731-7f63-45aa-94fe-2c7cf4a83a70",
    "metadata": {
      "status": "ready",
      "kind": "main",
      "hadK8s": true,
      "hadJob": true,
      "hadImage": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "c37f4aba-9724-46c0-a156-ac9dbab83677",
    "timestamp": "2026-07-06T14:04:09.547Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "f6639d8c-27e7-41c9-a00e-4e606df7ea62",
    "targetResourceId": "17fe34f6-db5f-47f0-b652-8320f7671521",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "a2917342-eae1-4c8a-a45f-b8573728dc32",
    "timestamp": "2026-07-06T14:05:24.625Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "f6639d8c-27e7-41c9-a00e-4e606df7ea62",
    "targetResourceId": "17fe34f6-db5f-47f0-b652-8320f7671521",
    "metadata": {
      "status": "ready",
      "kind": "main",
      "hadK8s": true,
      "hadJob": true,
      "hadImage": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "f2b10ee1-9324-427a-95d5-f3591e75024f",
    "timestamp": "2026-07-06T14:05:40.675Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "f6639d8c-27e7-41c9-a00e-4e606df7ea62",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "harborRepoDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "3139d2a0-f588-4a26-a153-846df0ffd96f",
    "timestamp": "2026-07-06T15:21:25.819Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "9f6cf377-0a8a-46c3-9c16-252f5af1fae0",
    "timestamp": "2026-07-06T15:21:28.151Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "e75cb3e8-dcdd-4a4a-894c-9b3961e61ffd",
    "timestamp": "2026-07-06T15:21:35.263Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "d1056c33-6c3d-41bf-b0e1-6b210b6563f8",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "a0371a65-e31a-4d36-9043-207a92e44105",
    "timestamp": "2026-07-06T16:01:36.925Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "d1056c33-6c3d-41bf-b0e1-6b210b6563f8",
    "metadata": {
      "status": "failed",
      "kind": "main",
      "hadK8s": false,
      "hadJob": true,
      "hadImage": true,
      "imageDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "9cb3d85e-8c05-4766-adbe-8bc50f6ba87b",
    "timestamp": "2026-07-06T16:01:38.539Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "008c9181-2049-4af5-bf94-3d8dababeda1",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "79b65ea6-c7f4-4393-9240-54ba19097302",
    "timestamp": "2026-07-06T16:02:43.767Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "21e7f346-8da7-44b7-bba4-652bdb7612ab",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "9b36490c-2535-45e0-8f16-27f70f3023b2",
    "timestamp": "2026-07-06T16:03:29.851Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "008c9181-2049-4af5-bf94-3d8dababeda1",
    "metadata": {
      "status": "ready",
      "kind": "main",
      "hadK8s": true,
      "hadJob": true,
      "hadImage": true,
      "imageDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "fc0b6a6e-628d-4161-87b6-0e00b244f957",
    "timestamp": "2026-07-06T16:15:54.142Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "21e7f346-8da7-44b7-bba4-652bdb7612ab",
    "metadata": {
      "status": "ready",
      "kind": "main",
      "hadK8s": true,
      "hadJob": true,
      "hadImage": true,
      "imageDeleted": false,
      "imageDeleteError": "fetch failed / unable to verify the first certificate; if the root CA is installed locally, try running Node.js with --use-system-ca"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "5ea98c9f-de64-47e0-8bd9-35f4e9fe79a1",
    "timestamp": "2026-07-06T16:27:24.789Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "42ee13fd-8808-47ac-aa09-2f4e9f5edcd8",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "92243b77-a20e-4fbd-8ac9-e6bcb3495e5b",
    "timestamp": "2026-07-06T16:35:25.471Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "42ee13fd-8808-47ac-aa09-2f4e9f5edcd8",
    "metadata": {
      "status": "ready",
      "kind": "main",
      "hadK8s": true,
      "hadJob": true,
      "hadImage": true,
      "imageDeleted": false,
      "imageDeleteError": "fetch failed / unable to verify the first certificate; if the root CA is installed locally, try running Node.js with --use-system-ca"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "8ccb28b2-3271-4961-9fcf-9e9aa29c77a5",
    "timestamp": "2026-07-06T17:05:02.527Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "5aeb8f7c-19f7-486d-bd71-078a25bd7204",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "efebfaaf-a800-45bc-92ab-d4052f11dfbb",
    "timestamp": "2026-07-06T17:06:30.099Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "5aeb8f7c-19f7-486d-bd71-078a25bd7204",
    "metadata": {
      "status": "ready",
      "kind": "main",
      "hadK8s": true,
      "hadJob": true,
      "hadImage": true,
      "imageDeleted": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "4b76ce82-ea8b-45e5-867f-a63500ab229b",
    "timestamp": "2026-07-06T17:07:22.067Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "2183fe43-e446-418a-a21a-68cb13802b8b",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "328010e9-d35c-4d44-9064-ad6715c24d81",
    "timestamp": "2026-07-06T17:08:12.838Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "2183fe43-e446-418a-a21a-68cb13802b8b",
    "metadata": {
      "status": "ready",
      "kind": "main",
      "hadK8s": true,
      "hadJob": true,
      "hadImage": true,
      "imageDeleted": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "48f7be41-5f17-4cc9-a28b-b87f210c9be0",
    "timestamp": "2026-07-06T17:17:22.410Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "d8329e1f-3884-4ed7-94ae-be6c6ae89efe",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "071941ef-6550-4190-80f8-4fbc6db0267f",
    "timestamp": "2026-07-06T17:18:39.285Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "d8329e1f-3884-4ed7-94ae-be6c6ae89efe",
    "metadata": {
      "status": "ready",
      "kind": "main",
      "hadK8s": true,
      "hadJob": true,
      "hadImage": true,
      "imageDeleted": false,
      "imageDeleteError": "fetch failed / unable to verify the first certificate; if the root CA is installed locally, try running Node.js with --use-system-ca"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "140829b1-0f4b-48fa-8a00-16727aaeb249",
    "timestamp": "2026-07-06T17:31:35.101Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "ac7d0653-7760-446b-b745-2d6a2d055b3e",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "82de6ad8-b0fb-421c-8165-d63f653ecdfc",
    "timestamp": "2026-07-06T17:32:27.080Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "ac7d0653-7760-446b-b745-2d6a2d055b3e",
    "metadata": {
      "status": "ready",
      "kind": "main",
      "hadK8s": true,
      "hadJob": true,
      "hadImage": true,
      "imageDeleted": false,
      "imageDeleteError": "fetch failed / unable to verify the first certificate; if the root CA is installed locally, try running Node.js with --use-system-ca"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "f84184c6-1203-40d6-acee-6f1a48f6dd4e",
    "timestamp": "2026-07-06T17:38:39.470Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "900e5c6b-9bcb-4577-adf1-0f9d75c65112",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "18b61ca5-5838-4b08-9ee5-3a528861e585",
    "timestamp": "2026-07-06T17:40:02.322Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "targetResourceId": "900e5c6b-9bcb-4577-adf1-0f9d75c65112",
    "metadata": {
      "status": "ready",
      "kind": "main",
      "hadK8s": true,
      "hadJob": true,
      "hadImage": true,
      "imageDeleted": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "4d5b667b-5447-4d3e-8449-10f1b7cd8b94",
    "timestamp": "2026-07-06T17:40:36.362Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "ead4b969-097c-43a5-b69c-749bb28f178d",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "harborRepoDeleted": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "fe49ad65-4db7-47ac-a087-551bab20ec49",
    "timestamp": "2026-07-08T22:17:58.207Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "1cab14b8-4da3-46f4-90d4-427056a99ee1",
    "timestamp": "2026-07-08T22:18:00.973Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "65a13466-d62a-4c68-80f2-fc62637c5d16",
    "timestamp": "2026-07-08T22:18:06.442Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "281daa51-d078-4c9f-8711-8184f5f6d066",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "6bddd8a7-2720-4db6-bb8a-eaa4dac42642",
    "timestamp": "2026-07-09T04:35:07.435Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "281daa51-d078-4c9f-8711-8184f5f6d066",
    "metadata": {
      "status": "failed",
      "kind": "main",
      "hadK8s": false,
      "hadJob": false,
      "hadImage": false,
      "imageDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "245b1932-b7ba-4931-a3c4-4befc941f3e6",
    "timestamp": "2026-07-09T04:35:08.534Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "28b95f8d-48b1-4dfc-8bd5-00ef74e9feb6",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "f45c4ed3-4898-4c30-9c7d-0d3494c1a131",
    "timestamp": "2026-07-09T04:58:01.667Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.delete",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "28b95f8d-48b1-4dfc-8bd5-00ef74e9feb6",
    "metadata": {
      "status": "failed",
      "kind": "main",
      "hadK8s": false,
      "hadJob": false,
      "hadImage": false,
      "imageDeleted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "2f27ba49-82db-4ee2-94d1-11f968560b5c",
    "timestamp": "2026-07-09T04:58:03.259Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "deployment.create",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "42df2062-194a-416c-8347-93c76bf59867",
    "metadata": {
      "source": "manual",
      "sha": "HEAD"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "8c11e3c5-6b2f-4e99-83dd-0b195ae4444c",
    "timestamp": "2026-07-09T05:33:01.703Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.add",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "hostname": "devos.idevcoder.com"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "85b89790-1646-4c93-ab79-3295912a24a6",
    "timestamp": "2026-07-09T05:33:54.076Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": false,
      "reason": "DNS lookup failed (queryCname ECONNREFUSED devos.idevcoder.com). Wait for DNS to propagate after adding the CNAME, then retry."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "7704bcbc-6a9b-4eaf-b69b-3a84972f07ee",
    "timestamp": "2026-07-09T05:34:00.097Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": false,
      "reason": "DNS lookup failed (queryCname ECONNREFUSED devos.idevcoder.com). Wait for DNS to propagate after adding the CNAME, then retry."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "3f30f311-f46c-4273-a2ba-ee9b4e20e643",
    "timestamp": "2026-07-09T05:34:00.761Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": false,
      "reason": "DNS lookup failed (queryCname ECONNREFUSED devos.idevcoder.com). Wait for DNS to propagate after adding the CNAME, then retry."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "18ac9b09-0b69-47ad-bccc-63b7526028c6",
    "timestamp": "2026-07-09T05:38:33.393Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": true,
      "warning": "Tunnel rule provisioning failed: CF token has no accessible accounts — set CF_ACCOUNT_ID explicitly."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "075b886c-9843-45a8-8039-35d23295d5e6",
    "timestamp": "2026-07-09T05:38:39.312Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": true,
      "warning": "Tunnel rule provisioning failed: CF token has no accessible accounts — set CF_ACCOUNT_ID explicitly."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "66e85930-2de1-472c-b2e5-13056d826275",
    "timestamp": "2026-07-09T09:32:16.525Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "user.cloudflare.account.add",
    "targetResourceId": "948cb595-9a7c-4d67-bb6b-a7e14294b4ef",
    "metadata": {
      "accountId": "58ac8e42a9972577ef21bfb3ff9811f1",
      "tunnelId": "948cb595-9a7c-4d67-bb6b-a7e14294b4ef",
      "label": "idevcoder.com",
      "adopted": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "1de36bff-35b6-4fae-8955-6cdcb9b656de",
    "timestamp": "2026-07-09T09:40:53.206Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": false,
      "reason": "DNS lookup failed (ENODATA). Wait for DNS to propagate after adding the CNAME, then retry."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "9914b04d-547c-4be9-b3f9-c83f7862ab6a",
    "timestamp": "2026-07-09T09:41:09.828Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": false,
      "reason": "DNS lookup failed (ENODATA). Wait for DNS to propagate after adding the CNAME, then retry."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "2fb2fa29-4c5f-4648-a3ac-e56359d88799",
    "timestamp": "2026-07-09T09:41:52.277Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": false,
      "reason": "DNS lookup failed (ENODATA). Wait for DNS to propagate after adding the CNAME, then retry."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "9eaa51b2-71ce-41dd-aa4a-155f5a3068a2",
    "timestamp": "2026-07-09T09:54:45.475Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "51ddbb15-d755-42bf-8ba9-690dfa72bc1b",
    "timestamp": "2026-07-09T10:16:53.705Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "530aedaa-517a-48ad-897d-67c76bef92d2",
    "timestamp": "2026-07-09T10:17:26.668Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.reprobe",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "hostname": "devos.idevcoder.com",
      "tunnelRuleEnsured": true,
      "connectorRestarted": false,
      "tunnelRuleError": null,
      "connectorRestartError": "HTTP-Code: 400\nMessage: Unknown API Status Code!\nBody: \"{\\\"kind\\\":\\\"Status\\\",\\\"apiVersion\\\":\\\"v1\\\",\\\"metadata\\\":{},\\\"status\\\":\\\"Failure\\\",\\\"message\\\":\\\"error decoding patch: json: cannot unmarshal obj"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "006b1da8-dd35-4708-a8d0-122c3627b5e5",
    "timestamp": "2026-07-09T10:18:18.852Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "5e3c2939-c7ab-4e9e-87b5-a2547d8f354c",
    "timestamp": "2026-07-09T10:31:14.639Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "ace2ceea-2c45-4c74-a64c-6ec170837472",
    "timestamp": "2026-07-09T10:37:20.368Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "28256fe9-31f1-462a-9e30-bff5293ce68a",
    "timestamp": "2026-07-09T10:47:59.636Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "0c7211c2-5685-4580-851a-ac01d68c731d",
    "timestamp": "2026-07-09T10:57:25.124Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "e7ad4834-ae1e-4bcc-b8b7-4b230b0f62cd",
    "timestamp": "2026-07-09T11:16:58.066Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "349d7a9a-44aa-4206-8fb8-211a48c0e9ba",
    "timestamp": "2026-07-09T11:41:03.627Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "38385a52-4d94-453e-adc0-1d9ba4b46864",
    "timestamp": "2026-07-09T11:41:29.877Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.remove",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "hostname": "devos.idevcoder.com",
      "wasActive": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "a235f391-5513-4b40-93e5-295ecd8fc9fd",
    "timestamp": "2026-07-09T11:42:38.576Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.add",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevocer.com",
    "metadata": {
      "hostname": "devos.idevocer.com"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "8bf9edef-0f76-4ac6-87ec-010b96a157ab",
    "timestamp": "2026-07-09T11:42:42.982Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevocer.com",
    "metadata": {
      "success": false,
      "reason": "DNS lookup failed (ENOTFOUND). No CNAME or A records found yet — wait a minute for DNS to propagate after adding the CNAME, then retry."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "039937fe-1be2-4ed3-984a-25457f88139c",
    "timestamp": "2026-07-09T11:44:06.951Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevocer.com",
    "metadata": {
      "success": false,
      "reason": "DNS lookup failed (ENOTFOUND). No CNAME or A records found yet — wait a minute for DNS to propagate after adding the CNAME, then retry."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "29ef2a84-6208-4324-9bd7-ae3adbb42f74",
    "timestamp": "2026-07-09T11:44:07.816Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevocer.com",
    "metadata": {
      "success": false,
      "reason": "DNS lookup failed (ENOTFOUND). No CNAME or A records found yet — wait a minute for DNS to propagate after adding the CNAME, then retry."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "ef8e629f-845e-4e45-a149-751377449320",
    "timestamp": "2026-07-09T11:44:35.925Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevocer.com",
    "metadata": {
      "success": false,
      "reason": "DNS lookup failed (ENOTFOUND). No CNAME or A records found yet — wait a minute for DNS to propagate after adding the CNAME, then retry."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "44820652-c932-4786-8621-d71cd2068cc3",
    "timestamp": "2026-07-09T11:44:36.614Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevocer.com",
    "metadata": {
      "success": false,
      "reason": "DNS lookup failed (ENOTFOUND). No CNAME or A records found yet — wait a minute for DNS to propagate after adding the CNAME, then retry."
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "3a1684a1-6060-4135-9c00-14131e6d69aa",
    "timestamp": "2026-07-09T11:44:56.287Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.remove",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevocer.com",
    "metadata": {
      "hostname": "devos.idevocer.com",
      "wasActive": false
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "83848bc2-6644-4f1e-8dfb-d8dd6c632723",
    "timestamp": "2026-07-09T11:44:58.041Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.add",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "hostname": "devos.idevcoder.com"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "0734e08a-f213-4c94-8362-83f7c32b2799",
    "timestamp": "2026-07-09T11:45:03.900Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.domain.verify",
    "projectId": "6bc2e981-7a78-46db-9283-7e397cb86439",
    "targetResourceId": "devos.idevcoder.com",
    "metadata": {
      "success": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "70431bae-23a4-4f34-bd28-4430d1f69c45",
    "timestamp": "2026-07-09T12:15:29.795Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "user.cloudflare.account.update",
    "targetResourceId": "948cb595-9a7c-4d67-bb6b-a7e14294b4ef",
    "metadata": {
      "accountId": "58ac8e42a9972577ef21bfb3ff9811f1",
      "label": "idevcoder.com"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "50b296b9-dec2-4c4a-84dd-e3aeab85ddaf",
    "timestamp": "2026-07-09T12:16:06.731Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "user.cloudflare.account.update",
    "targetResourceId": "948cb595-9a7c-4d67-bb6b-a7e14294b4ef",
    "metadata": {
      "accountId": "58ac8e42a9972577ef21bfb3ff9811f1",
      "label": "idevcoder.com"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "b92ba2cf-0547-48ed-93eb-6075c9bbfd4e",
    "timestamp": "2026-07-09T12:31:43.611Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "pat.create",
    "targetResourceId": "b1973caf-a46c-4924-9dff-8a4cd83cff45",
    "metadata": {
      "name": "test",
      "prefix": "hZ10s2Zg",
      "scopes": [
        "read"
      ]
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "03cb629b-fa83-43cb-964d-1a1be325be95",
    "timestamp": "2026-07-09T12:40:59.388Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "pat.create",
    "targetResourceId": "4fc1d010-bda0-4bd3-b4f6-8b385e425dbe",
    "metadata": {
      "name": "test2",
      "prefix": "-jvstmUY",
      "scopes": [
        "read",
        "deploy",
        "write",
        "admin"
      ]
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "7d299521-01b4-45ee-8f02-d78329bcd097",
    "timestamp": "2026-07-09T12:48:12.921Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "pat.revoke",
    "targetResourceId": "4fc1d010-bda0-4bd3-b4f6-8b385e425dbe",
    "metadata": {
      "name": "test2",
      "prefix": "-jvstmUY"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "766ef83e-8f9a-4de7-8e70-92a6f9e67c9d",
    "timestamp": "2026-07-09T14:49:58.042Z",
    "actorUserId": "df1d9347-79b5-4b34-b5b1-79de3d19fcd8",
    "actorUsername": "nattbl49",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "6d368c0a-3530-427a-8da8-048c861b4465",
    "timestamp": "2026-07-09T14:50:27.248Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "55607b71-3f2c-41af-a29a-f79f2c688e2e",
    "timestamp": "2026-07-09T14:50:45.105Z",
    "actorUserId": "df1d9347-79b5-4b34-b5b1-79de3d19fcd8",
    "actorUsername": "nattbl49",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "3562b625-4802-4d6c-8dda-53375d2cd449",
    "timestamp": "2026-07-09T15:08:48.401Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "3d7f482c-2b4a-43e6-ab4a-5f28e1affbfb",
    "timestamp": "2026-07-09T15:15:46.246Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "df199db8-a326-4201-aa37-082b0bead155",
    "timestamp": "2026-07-09T15:19:57.522Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "d441e35d-3ba8-4759-a51c-d2b08e170cf3",
    "timestamp": "2026-07-09T16:45:45.216Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "65c3615c-cb4f-46fc-bc6a-c6aa0bcc6446",
    "timestamp": "2026-07-09T19:29:42.876Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.inspect-git",
    "projectId": "unknown",
    "metadata": {
      "url": "https://github.com/n-devs/devOS.git",
      "defaultBranch": "devin/1773664369-init-kernel",
      "hasPackageJson": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "a882a35d-84cb-48e7-aa4a-741164f19f14",
    "timestamp": "2026-07-09T19:29:56.089Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.create",
    "projectId": "0fd407e1-7a2e-475c-a864-4f92ccc44a92",
    "metadata": {
      "name": "devOS",
      "framework": "auto",
      "scriptsCount": 3,
      "startScript": "start",
      "buildScript": "",
      "installScript": ""
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "9aa1fc36-b2b6-44c3-83fa-aae137889fc7",
    "timestamp": "2026-07-09T19:30:16.080Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "project.delete",
    "projectId": "0fd407e1-7a2e-475c-a864-4f92ccc44a92",
    "metadata": {
      "name": "devOS",
      "deploymentsRemoved": 0,
      "k8sTornDown": 0,
      "jobsDeleted": 0,
      "harborRepoDeleted": true
    },
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "a6170c35-267c-4d25-9bb0-6ce7882b820b",
    "timestamp": "2026-07-15T14:43:44.766Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "user.cloudflare.account.remove",
    "targetResourceId": "570e1727-c8ea-4439-8b72-413d97d616cb",
    "ipAddress": "127.0.0.1"
  },
  {
    "id": "d5f9baa1-96d2-426e-9dd8-d2e6aeb3b80b",
    "timestamp": "2026-07-19T15:21:20.602Z",
    "actorUserId": "9d33fb31-b331-43c7-944c-a290bc57088f",
    "actorUsername": "n-devs",
    "action": "auth.login",
    "metadata": {
      "provider": "github"
    },
    "ipAddress": "127.0.0.1"
  }
];
