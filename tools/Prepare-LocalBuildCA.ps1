# Optional Windows helper for HTTPS inspection already trusted by this machine.
# Validates the normal TLS chain. Never bypasses hostname or trust errors.
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$certificateChain = [System.Collections.Generic.List[System.Security.Cryptography.X509Certificates.X509Certificate2]]::new()
$validator = [System.Net.Security.RemoteCertificateValidationCallback]{
    param($sender, $certificate, $chain, $errors)
    foreach ($element in $chain.ChainElements) {
        $certificateChain.Add([System.Security.Cryptography.X509Certificates.X509Certificate2]::new($element.Certificate.RawData))
    }
    return $errors -eq [System.Net.Security.SslPolicyErrors]::None
}
$connection = [System.Net.Sockets.TcpClient]::new('repo.maven.apache.org', 443)
$tlsStream = [System.Net.Security.SslStream]::new($connection.GetStream(), $false, $validator)
try {
    $tlsStream.AuthenticateAsClient('repo.maven.apache.org')
    if ($certificateChain.Count -lt 2) { throw 'No validated issuing chain was returned.' }
    $rootCertificate = $certificateChain[$certificateChain.Count - 1]
    $certificateDirectory = Join-Path $projectRoot '.local-certs'
    New-Item -ItemType Directory -Force $certificateDirectory | Out-Null
    $pem = "-----BEGIN CERTIFICATE-----`n" + [Convert]::ToBase64String($rootCertificate.RawData, [Base64FormattingOptions]::InsertLineBreaks) + "`n-----END CERTIFICATE-----`n"
    [IO.File]::WriteAllText((Join-Path $certificateDirectory 'maven-root.pem'), $pem)
    @'
services:
  spring:
    build:
      secrets:
        - build_ca
  ml-service:
    build:
      secrets:
        - build_ca
  dashboard:
    build:
      secrets:
        - build_ca
secrets:
  build_ca:
    file: ./.local-certs/maven-root.pem
'@ | Set-Content -LiteralPath (Join-Path $projectRoot 'compose.local-ca.yaml') -Encoding utf8
    Write-Output "Validated local build CA: $($rootCertificate.Subject)"
    Write-Output "SHA-256: $($rootCertificate.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256))"
    Write-Output 'Build with: docker compose -f compose.yaml -f compose.local-ca.yaml up --build -d'
} finally {
    $tlsStream.Dispose()
    $connection.Dispose()
}
