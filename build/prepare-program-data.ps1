$ErrorActionPreference = 'Stop'
$programData = [Environment]::GetFolderPath('CommonApplicationData')
$administrators = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
$system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$users = [Security.Principal.SecurityIdentifier]::new('S-1-5-11')
$trustedOwners = @($administrators.Value, $system.Value)

function Initialize-Directory($path, $userRights) {
    if (-not (Test-Path -LiteralPath $path)) {
        $acl = [Security.AccessControl.DirectorySecurity]::new()
        $acl.SetOwner($administrators)
        $acl.SetAccessRuleProtection($true, $false)
        foreach ($identity in @($administrators, $system)) {
            $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
                $identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'
            ))
        }
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($users, $userRights, 'Allow'))
        [void] [IO.Directory]::CreateDirectory($path, $acl)
    }

    $item = Get-Item -LiteralPath $path -Force
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $trustedOwners -notcontains $item.GetAccessControl().GetOwner([Security.Principal.SecurityIdentifier]).Value) {
        throw "Directorio compartido inválido: $path"
    }
}

$datech = Join-Path $programData 'Datech'
Initialize-Directory $datech 'ReadAndExecute'
Initialize-Directory (Join-Path $datech 'NorteL') 'ReadAndExecute,CreateDirectories'
