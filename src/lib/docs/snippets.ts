// Contoh pemakaian gateway S3 per bahasa. Semua memakai path-style, region "auto", dan mematikan checksum tambahan
// (gateway tidak mendukung chunked/trailer signing). Bucket = ID bucket dari halaman API Key.
export type Snippet = { id: string; label: string; file: string; install?: string; code: string };

export function buildSnippets(endpoint: string): Snippet[] {
  return [
    {
      id: 'cli',
      label: 'AWS CLI',
      file: 'terminal',
      install: 'AWS CLI v2',
      code: `export AWS_ACCESS_KEY_ID="ACCESS_KEY_ID"
export AWS_SECRET_ACCESS_KEY="SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION="auto"
export AWS_ENDPOINT_URL="${endpoint}"
export AWS_REQUEST_CHECKSUM_CALCULATION="when_required"
export AWS_RESPONSE_CHECKSUM_VALIDATION="when_required"

aws configure set default.s3.addressing_style path
aws configure set default.s3.multipart_threshold 8MB
aws configure set default.s3.multipart_chunksize 8MB

aws s3 cp ./hello.txt s3://BUCKET_ID/hello.txt
aws s3 ls s3://BUCKET_ID/
aws s3 cp s3://BUCKET_ID/hello.txt ./hello-copy.txt
aws s3 rm s3://BUCKET_ID/hello.txt`
    },
    {
      id: 'node',
      label: 'Node.js',
      file: 'storage.mjs',
      install: 'npm i @aws-sdk/client-s3',
      code: `import {
  S3Client, PutObjectCommand, GetObjectCommand, ListObjectsV2Command, DeleteObjectCommand
} from "@aws-sdk/client-s3";

const s3 = new S3Client({
  region: "auto",
  endpoint: "${endpoint}",
  forcePathStyle: true,
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
  credentials: { accessKeyId: "ACCESS_KEY_ID", secretAccessKey: "SECRET_ACCESS_KEY" },
});
const Bucket = "BUCKET_ID";

await s3.send(new PutObjectCommand({ Bucket, Key: "hello.txt", Body: "halo dunia" }));

const list = await s3.send(new ListObjectsV2Command({ Bucket, Prefix: "" }));
console.log(list.Contents?.map((item) => item.Key));

const object = await s3.send(new GetObjectCommand({ Bucket, Key: "hello.txt" }));
console.log(await object.Body.transformToString());

await s3.send(new DeleteObjectCommand({ Bucket, Key: "hello.txt" }));

// File besar: pakai @aws-sdk/lib-storage dengan partSize 8 MiB
// import { Upload } from "@aws-sdk/lib-storage";
// await new Upload({ client: s3, params: { Bucket, Key, Body }, partSize: 8 * 1024 * 1024 }).done();`
    },
    {
      id: 'python',
      label: 'Python',
      file: 'storage.py',
      install: 'pip install boto3',
      code: `import boto3
from botocore.config import Config

s3 = boto3.client(
    "s3",
    endpoint_url="${endpoint}",
    region_name="auto",
    aws_access_key_id="ACCESS_KEY_ID",
    aws_secret_access_key="SECRET_ACCESS_KEY",
    config=Config(
        signature_version="s3v4",
        s3={"addressing_style": "path"},
        request_checksum_calculation="when_required",
        response_checksum_validation="when_required",
    ),
)
bucket = "BUCKET_ID"

s3.put_object(Bucket=bucket, Key="hello.txt", Body=b"halo dunia")

for item in s3.list_objects_v2(Bucket=bucket).get("Contents", []):
    print(item["Key"])

body = s3.get_object(Bucket=bucket, Key="hello.txt")["Body"].read()
print(body.decode())

s3.delete_object(Bucket=bucket, Key="hello.txt")

# File besar: part size 8 MiB
from boto3.s3.transfer import TransferConfig
mib8 = 8 * 1024 * 1024
s3.upload_file("big.bin", bucket, "big.bin",
               Config=TransferConfig(multipart_threshold=mib8, multipart_chunksize=mib8))`
    },
    {
      id: 'go',
      label: 'Go',
      file: 'main.go',
      install: 'go get github.com/aws/aws-sdk-go-v2/service/s3 github.com/aws/aws-sdk-go-v2/config',
      code: `package main

import (
	"context"
	"fmt"
	"strings"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

func main() {
	ctx := context.TODO()
	cfg, err := config.LoadDefaultConfig(ctx,
		config.WithRegion("auto"),
		config.WithCredentialsProvider(credentials.NewStaticCredentialsProvider("ACCESS_KEY_ID", "SECRET_ACCESS_KEY", "")),
		config.WithRequestChecksumCalculation(aws.RequestChecksumCalculationWhenRequired),
		config.WithResponseChecksumValidation(aws.ResponseChecksumValidationWhenRequired),
	)
	if err != nil {
		panic(err)
	}
	client := s3.NewFromConfig(cfg, func(o *s3.Options) {
		o.BaseEndpoint = aws.String("${endpoint}")
		o.UsePathStyle = true
	})
	bucket := aws.String("BUCKET_ID")

	_, err = client.PutObject(ctx, &s3.PutObjectInput{Bucket: bucket, Key: aws.String("hello.txt"), Body: strings.NewReader("halo dunia")})
	if err != nil {
		panic(err)
	}

	list, _ := client.ListObjectsV2(ctx, &s3.ListObjectsV2Input{Bucket: bucket})
	for _, item := range list.Contents {
		fmt.Println(*item.Key)
	}

	_, _ = client.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: bucket, Key: aws.String("hello.txt")})
}`
    },
    {
      id: 'php',
      label: 'PHP',
      file: 'storage.php',
      install: 'composer require aws/aws-sdk-php',
      code: `<?php
require 'vendor/autoload.php';

use Aws\\S3\\S3Client;

$s3 = new S3Client([
    'version' => 'latest',
    'region' => 'auto',
    'endpoint' => '${endpoint}',
    'use_path_style_endpoint' => true,
    'request_checksum_calculation' => 'when_required',
    'response_checksum_validation' => 'when_required',
    'credentials' => ['key' => 'ACCESS_KEY_ID', 'secret' => 'SECRET_ACCESS_KEY'],
]);
$bucket = 'BUCKET_ID';

$s3->putObject(['Bucket' => $bucket, 'Key' => 'hello.txt', 'Body' => 'halo dunia']);

foreach ($s3->listObjectsV2(['Bucket' => $bucket])['Contents'] ?? [] as $item) {
    echo $item['Key'], PHP_EOL;
}

echo $s3->getObject(['Bucket' => $bucket, 'Key' => 'hello.txt'])['Body'];

$s3->deleteObject(['Bucket' => $bucket, 'Key' => 'hello.txt']);`
    },
    {
      id: 'java',
      label: 'Java',
      file: 'Storage.java',
      install: 'software.amazon.awssdk:s3 (2.30 atau lebih baru)',
      code: `import java.net.URI;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation;
import software.amazon.awssdk.core.checksums.ResponseChecksumValidation;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.*;

public class Storage {
  public static void main(String[] args) {
    S3Client s3 = S3Client.builder()
        .region(Region.of("auto"))
        .endpointOverride(URI.create("${endpoint}"))
        .forcePathStyle(true)
        .requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED)
        .responseChecksumValidation(ResponseChecksumValidation.WHEN_REQUIRED)
        .credentialsProvider(StaticCredentialsProvider.create(
            AwsBasicCredentials.create("ACCESS_KEY_ID", "SECRET_ACCESS_KEY")))
        .build();
    String bucket = "BUCKET_ID";

    s3.putObject(PutObjectRequest.builder().bucket(bucket).key("hello.txt").build(),
        RequestBody.fromString("halo dunia"));

    s3.listObjectsV2(ListObjectsV2Request.builder().bucket(bucket).build())
        .contents().forEach(item -> System.out.println(item.key()));

    String text = s3.getObjectAsBytes(GetObjectRequest.builder().bucket(bucket).key("hello.txt").build())
        .asUtf8String();
    System.out.println(text);

    s3.deleteObject(DeleteObjectRequest.builder().bucket(bucket).key("hello.txt").build());
  }
}`
    },
    {
      id: 'ruby',
      label: 'Ruby',
      file: 'storage.rb',
      install: 'gem install aws-sdk-s3',
      code: `require "aws-sdk-s3"

s3 = Aws::S3::Client.new(
  region: "auto",
  endpoint: "${endpoint}",
  force_path_style: true,
  request_checksum_calculation: "when_required",
  response_checksum_validation: "when_required",
  credentials: Aws::Credentials.new("ACCESS_KEY_ID", "SECRET_ACCESS_KEY")
)
bucket = "BUCKET_ID"

s3.put_object(bucket: bucket, key: "hello.txt", body: "halo dunia")

s3.list_objects_v2(bucket: bucket).contents.each { |item| puts item.key }

puts s3.get_object(bucket: bucket, key: "hello.txt").body.read

s3.delete_object(bucket: bucket, key: "hello.txt")`
    },
    {
      id: 'dotnet',
      label: 'C# (.NET)',
      file: 'Program.cs',
      install: 'dotnet add package AWSSDK.S3',
      code: `using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;

var config = new AmazonS3Config
{
    ServiceURL = "${endpoint}",
    AuthenticationRegion = "auto",
    ForcePathStyle = true,
    RequestChecksumCalculation = RequestChecksumCalculation.WHEN_REQUIRED,
    ResponseChecksumValidation = ResponseChecksumValidation.WHEN_REQUIRED,
};
using var s3 = new AmazonS3Client(new BasicAWSCredentials("ACCESS_KEY_ID", "SECRET_ACCESS_KEY"), config);
const string bucket = "BUCKET_ID";

await s3.PutObjectAsync(new PutObjectRequest { BucketName = bucket, Key = "hello.txt", ContentBody = "halo dunia" });

var list = await s3.ListObjectsV2Async(new ListObjectsV2Request { BucketName = bucket });
foreach (var item in list.S3Objects) Console.WriteLine(item.Key);

using var response = await s3.GetObjectAsync(bucket, "hello.txt");
using var reader = new StreamReader(response.ResponseStream);
Console.WriteLine(await reader.ReadToEndAsync());

await s3.DeleteObjectAsync(bucket, "hello.txt");`
    },
    {
      id: 'rclone',
      label: 'rclone',
      file: '~/.config/rclone/rclone.conf',
      install: 'rclone',
      code: `[r2hub]
type = s3
provider = Other
access_key_id = ACCESS_KEY_ID
secret_access_key = SECRET_ACCESS_KEY
endpoint = ${endpoint}
region = auto
force_path_style = true
no_check_bucket = true
upload_cutoff = 8M
chunk_size = 8M

# Pemakaian:
#   rclone lsf r2hub:BUCKET_ID
#   rclone copy ./folder r2hub:BUCKET_ID/folder
#   rclone cat r2hub:BUCKET_ID/hello.txt`
    }
  ];
}
