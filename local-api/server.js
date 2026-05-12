const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors()); // allow all origins for testing
app.use(express.json());

app.get("/inventory/list", (req, res) => {
  const serialCodes = req.query.serialCodes || "";

  // ✅ return your exact sample response (you can make it dynamic later)
  res.json({
    result: [
      {
            "tenantCode": "GWCTX",
            "serialCode": "UPS122904691",
            "status": "Listed",
            "title": "Women's Sweaters",
            "supplierCode": "1270",
            "supplierName": "South Congress",
            "thumbnail": {
                "imagePath": "https://storeportalprod01.z13.web.core.windows.net/files/uploaded/1a02dbf1-72b9-4b63-8b09-8a526ab56190.png"
            },
            "images": [
                {
                    "imagePath": "https://storeportalprod01.z13.web.core.windows.net/files/uploaded/1a02dbf1-72b9-4b63-8b09-8a526ab56190.png"
                },
                {
                    "imagePath": "https://storeportalprod01.z13.web.core.windows.net/files/uploaded/6df29df9-6dac-4bf6-ad52-5ac7e3e69dc6.png"
                },
                {
                    "imagePath": "https://storeportalprod01.z13.web.core.windows.net/files/uploaded/ac087f2f-7a82-4163-8419-58e6a79fdd10.png"
                }
            ],
            "rawImages": [
                {
                    "imagePath": "https://storeportalprod01.z13.web.core.windows.net/files/uploaded/aa083e2e-80ee-44e1-9236-f12375f8f0d3_original.png"
                },
                {
                    "imagePath": "https://storeportalprod01.z13.web.core.windows.net/files/uploaded/45400d8c-7d5e-4871-b8f5-e488b27f99bc_original.png"
                },
                {
                    "imagePath": "https://storeportalprod01.z13.web.core.windows.net/files/uploaded/fd5af10d-f27c-438c-9ac0-0e9cf9f04024_original.png"
                }
            ],
            "properties": {
                "title": "Women's Sweaters",
                "retailClass": "Softlines",
                "retailCategory": "Women's Softlines",
                "retailSubCategory": "Women's Outerwear",
                "brandLevel": "Ecom",
                "size": "S",
                "processorCode": "015545",
                "processorName": "Brian M.",
                "processorNotes": "",
                "condition": "Like New",
                "pieces": 1,
                "processingSegmentation": "Softlines"
            },
            "processing": {
                "handling": "softlines",
                "segmentation": "softlines",
                "createdDate": "2025-12-16",
                "statuses": {
                    "created": {
                        "actor": "015545",
                        "statusTimeUtc": "2025-12-16T18:29:25.8594841Z",
                        "statusDate": "2025-12-16",
                        "priorStatus": "Creating"
                    },
                    "packed": {
                        "actor": "015545",
                        "statusTimeUtc": "2025-12-16T18:29:26.0104125Z",
                        "statusDate": "2025-12-16",
                        "priorStatus": "created"
                    },
                    "processing": {
                        "actor": "127833",
                        "statusTimeUtc": "2025-12-23T21:13:39.6809615Z",
                        "statusDate": "2025-12-23",
                        "priorStatus": "Packed"
                    },
                    "pictures": {
                        "actor": "127833",
                        "statusTimeUtc": "2025-12-23T21:13:42.6393861Z",
                        "statusDate": "2025-12-23",
                        "priorStatus": "Processing"
                    },
                    "inventory": {
                        "actor": "128714",
                        "statusTimeUtc": "2025-12-30T21:50:16.2070431Z",
                        "statusDate": "2025-12-30",
                        "priorStatus": "Pictures"
                    },
                    "listed": {
                        "actor": "126822",
                        "statusTimeUtc": "2025-12-31T14:53:59.6293136Z",
                        "statusDate": "2025-12-31",
                        "priorStatus": "List"
                    }
                },
                "packedDate": "2025-12-16",
                "packedByLocationCode": "1270",
                "packedByTeamMember": "015545",
                "processingDate": "2025-12-23",
                "picturesDate": "2025-12-23",
                "toPicturesByLocationCode": "1102",
                "toPicturesByTeamMember": "127833",
                "inventoryDate": "2025-12-30",
                "toInventoryByLocationCode": "1102",
                "toInventoryByTeamMember": "128714",
                "locks": [
                    {
                        "lockedAtUtc": "2025-12-31T14:53:17.5318921Z",
                        "expiresUtc": "2025-12-31T15:08:17.5318921Z",
                        "lockPurpose": "listing",
                        "lockedBy": "joseph.lener@gwctx.org",
                        "lockedByLicenseCode": "095830"
                    }
                ],
                "listedDate": "2025-12-31"
            },
            "id": "52e348dd39954aefa5c08cfd84078ac6",
            "attributes": {
                "tenantCode": "GWCTX",
                "serialCode": "UPS122904691",
                "status": "Listed",
                "title": "Women's Sweaters",
                "supplierCode": "1270",
                "supplierName": "South Congress",
                "retailClass": "Softlines",
                "retailCategory": "Women's Softlines",
                "retailSubCategory": "Women's Outerwear",
                "size": "S",
                "brandLevel": "Ecom",
                "processorCode": "015545",
                "processorName": "Brian M.",
                "dimensions": {
                    "length": 2,
                    "width": 3,
                    "height": 4
                },
                "processorNotes": "",
                "condition": "Like New",
                "pieces": "1",
                "status_created": "015545",
                "status_changed": "2025-12-31T14:53:59.6580758Z",
                "createdByLocationCode": "1270",
                "createdByTeamMember": "015545",
                "status_packed": "015545",
                "packedByLocationCode": "1270",
                "packedByTeamMember": "015545",
                "status_processing": "127833",
                "status_pictures": "127833",
                "toPicturesByLocationCode": "1102",
                "toPicturesByTeamMember": "127833",
                "status_inventory": "128714",
                "toInventoryByLocationCode": "1102",
                "toInventoryByTeamMember": "128714",
                "upright_productId": "35007703",
                "upright_status": "list-ready",
                "status_listed": "126822"
            },
            "timestamps": {
                "createdTimeUtc": "2025-12-16T18:29:26.7725886Z",
                "modifiedTimeUtc": "2025-12-31T14:53:59.6293136Z"
            }
        }
    ],
    success: true,
    timeStamp: new Date().toISOString(),
    errorMessage: "",
    responseRef: "local-dev",
    durationMs: 1
  });
});

app.listen(5050, () => {
  console.log("✅ Local API running on http://localhost:5050");
});
